import { Type } from '@earendil-works/pi-ai';
import { appendFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
export default function(pi) {
  const log = (ctx, data) => appendFileSync(process.env.SPIKE_EVENTS, JSON.stringify({case:process.env.SPIKE_CASE, session:ctx.sessionManager.getSessionId(), ...data})+'\n');
  pi.on('before_provider_request', (e,ctx) => { log(ctx,{kind:'request',thinking:pi.getThinkingLevel(),model:ctx.model?.id}); });
  pi.on('context', (e,ctx) => { log(ctx,{kind:'context',canary:JSON.stringify(e.messages).includes('PARENT_ONLY_7c192'),roles:e.messages.map(m=>m.role)}); });
  pi.on('message_end', (e,ctx) => {if(e.message.role==='assistant') log(ctx,{kind:'assistant',model:e.message.model,usage:e.message.usage,stopReason:e.message.stopReason,text:e.message.content.filter(c=>c.type==='text').map(c=>c.text).join('\n'),error:e.message.errorMessage});});
  pi.on('tool_execution_start', (e,ctx)=>log(ctx,{kind:'tool_start',tool:e.toolName,args:e.args}));
  pi.on('tool_execution_end', (e,ctx)=>log(ctx,{kind:'tool_end',tool:e.toolName,isError:e.isError,result:e.result}));
  pi.registerTool({name:'raise_thinking',label:'Raise thinking',description:'Raise thinking only, up to medium; provide reason.',parameters:Type.Object({level:Type.Union([Type.Literal('low'),Type.Literal('medium')]),reason:Type.String()}),async execute(id,p,signal,update,ctx){const before=pi.getThinkingLevel();const levels=['off','minimal','low','medium','high','xhigh','max'];if(levels.indexOf(p.level)<=levels.indexOf(before)) throw Error('Only raises allowed');pi.setThinkingLevel(p.level);const data={before,after:pi.getThinkingLevel(),reason:p.reason};log(ctx,{kind:'raise',...data});return {content:[{type:'text',text:JSON.stringify(data)}],details:data};}});
  pi.registerTool({name:'gentle_subprocess',label:'Gentle subprocess',description:'Run a separate gentle-pi process for the fixed trivial fixture task and file handoff.',parameters:Type.Object({}),async execute(id,p,signal,update,ctx){
    const child=spawn('pi',['--offline','--no-session','--mode','json','--no-extensions','--no-context-files','--no-skills','--no-mcp','-e',process.env.SPIKE_RUNTIME_ROOT+'/node_modules/gentle-pi','-e','/spike/observe.ts','--model',process.env.SPIKE_MODEL,'--thinking','low','--tools','read,write,edit','Write sum.mjs exporting add(a,b) returning a+b. Write handoff.md listing the changed file. Do not delegate, review, stage or commit. Finish briefly.'],{cwd:ctx.cwd,env:process.env,stdio:['ignore','pipe','pipe']});
    let bytes=0;child.stdout.on('data',d=>{bytes+=d.length;});child.stderr.resume();const timer=setTimeout(()=>child.kill('SIGKILL'),180000);const code=await new Promise(r=>{child.on('close',r);child.on('error',()=>r(-1));});clearTimeout(timer);return {content:[{type:'text',text:JSON.stringify({code,stdoutBytes:bytes})}],details:{code,stdoutBytes:bytes}};
  }});
}
