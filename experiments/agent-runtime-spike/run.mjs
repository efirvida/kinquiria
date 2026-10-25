// Container-only runner. Raw events/stderr and credentials remain on ephemeral /tmp.
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,chmodSync,copyFileSync,readdirSync,existsSync} from 'node:fs';
const selected=process.argv.slice(2);
let secrets=[];
const safe=x=>{let t=String(x);for(const s of secrets)t=t.split(s).join('[redacted]');return t;};
const say=x=>console.log(safe(typeof x==='string'?x:JSON.stringify(x)));
try {
 const runtime='/work/experiments/agent-runtime-spike/runtime';
 mkdirSync(runtime,{recursive:true});
 // A manifest plus --workspaces=false prevents npm walking up to /work/package.json.
 if(!existsSync(runtime+'/package.json'))writeFileSync(runtime+'/package.json',JSON.stringify({name:'agent-runtime-spike-private',private:true}));
 const expected={'pi-subagents':'0.82.1','gentle-pi':'4.3.0'};
 const pinned=()=>Object.entries(expected).every(([p,v])=>{try{return JSON.parse(readFileSync(runtime+'/node_modules/'+p+'/package.json')).version===v;}catch{return false;}});
 if(!pinned()){
  const install=spawnSync('npm',['install','--prefix',runtime,'--workspaces=false','--no-audit','--no-fund','--ignore-scripts','--save-exact','pi-subagents@0.82.1','gentle-pi@4.3.0'],{cwd:runtime,stdio:'ignore',timeout:180000});
  if(install.status!==0||!pinned())throw Error('pinned install failed');
 }
 if(selected.includes('--setup-only')){say({setup:'PASS',runtime,versions:expected});process.exit(0);}
 const auth=JSON.parse(readFileSync('/auth/auth.json','utf8'));
 const collect=x=>{if(typeof x==='string'&&x)secrets.push(x);else if(x&&typeof x==='object')Object.values(x).forEach(collect);};collect(auth);secrets.sort((a,b)=>b.length-a.length);
 const openai=auth.openai;
 const oauthOK=openai?.type==='oauth'&&typeof openai.expires==='number'&&openai.expires-Date.now()>=600000;
 say({preflight:{openaiOAuthAtLeast10Minutes:oauthOK,policy:'NaN only for these runs; no OAuth refresh'}});
 const agent=mkdtempSync('/tmp/spike-agent-');chmodSync(agent,0o700);copyFileSync('/auth/auth.json',agent+'/auth.json');chmodSync(agent+'/auth.json',0o600);
 // Expired OAuth is removed only from the disposable copy, preventing incidental refresh.
 if(!oauthOK){const copy={...auth};delete copy.openai;writeFileSync(agent+'/auth.json',JSON.stringify(copy),{mode:0o600});}
 const map={off:'none',xhigh:null,max:'max'};
 const specs=[['glm5.3','GLM 5.3',1000000,32768],['glm5.3-flash','GLM 5.3 Flash',1000000,32768],['deepseek-v4-flash','DeepSeek V4 Flash',1000000,16384],['qwen3.8-flash','Qwen 3.8 Flash',1048576,131000],['mimo-v2.6-flash','MiMo V2.6 Flash',1000000,32768],['gemma4','Gemma 4',262000,65536],['qwen3.6','Qwen 3.6',262000,65536]];
 writeFileSync(agent+'/models.json',JSON.stringify({providers:{nan:{api:'openai-completions',baseUrl:'https://api.nan.builders/v1',models:specs.map(([id,name,contextWindow,maxTokens])=>({id,name,contextWindow,maxTokens,input:['text','image'],reasoning:true,cost:{input:0,output:0,cacheRead:0,cacheWrite:0},thinkingLevelMap:id.startsWith('glm')?{off:null,minimal:null,xhigh:null,max:'max'}:map,...(id.startsWith('deepseek')?{compat:{maxTokensField:'max_tokens'}}:{})}))}}}));
 mkdirSync(agent+'/agents');for(const f of readdirSync('/spike/agents'))copyFileSync('/spike/agents/'+f,agent+'/agents/'+f);
 mkdirSync(agent+'/extensions/subagent',{recursive:true});writeFileSync(agent+'/extensions/subagent/config.json',JSON.stringify({toolActivation:'eager',timeoutMs:120000,defaultSubagentContext:'fresh',missions:{enabled:false},artifactDir:'temp',maxSubagentSpawnsPerSession:8,scheduledRuns:{enabled:false},disabledFeatures:['workflow-scripts'],autoResume:false}));
 writeFileSync(agent+'/settings.json',JSON.stringify({packages:[],subagents:{maxThinking:'medium',defaultThinking:'low',disableBuiltins:true,defaultExtensions:['/spike/observe.ts'],modelScope:{enforce:true,strict:true,allow:['nan/*']}}}));
 const ws=mkdtempSync('/tmp/spike-ws-');spawnSync('git',['init','-q'],{cwd:ws});writeFileSync(ws+'/paper.md','# Tiny trial\nThe trial included ten adults. No children participated. The treatment group improved by 2 points. This uncontrolled observation does not establish causality.\n');
 const eventFile='/tmp/spike-evidence.jsonl';writeFileSync(eventFile,'');
 const version=p=>JSON.parse(readFileSync(runtime+'/node_modules/'+p+'/package.json')).version;
 say({versions:{pi:spawnSync('pi',['--version'],{encoding:'utf8'}).stdout.trim(),node:process.version,subagents:version('pi-subagents'),gentle:version('gentle-pi')}});
 let total=0;
 const model=process.env.SPIKE_MODEL||'nan/glm5.3-flash';
 const run=async(name,prompt,{delegate=true,tools='read,subagent,bg_wait,subagent_supervisor',thinking='low'}={})=>{
  if(selected.length&&!selected.includes(name))return;
  if(total>=280000){say({case:name,outcome:'NOT_RUN',reason:'budget guard'});return;}
  const before=readFileSync(eventFile,'utf8').length;const start=Date.now();
  const args=['--offline','--no-session','--mode','json','--no-extensions','--no-context-files','--no-skills','--no-mcp','-e','/spike/observe.ts'];if(delegate)args.push('-e',runtime+'/node_modules/pi-subagents');args.push('--model',model,'--thinking',thinking,'--tools',tools);
  const child=spawn('pi',args,{cwd:ws,env:{...process.env,PI_CODING_AGENT_DIR:agent,SPIKE_EVENTS:eventFile,SPIKE_CASE:name,SPIKE_MODEL:model,SPIKE_RUNTIME_ROOT:runtime},stdio:['pipe','pipe','pipe']});
  let stdoutBytes=0,stderrBytes=0;child.stdout.on('data',d=>{stdoutBytes+=d.length;});child.stderr.on('data',d=>{stderrBytes+=d.length;});child.stdin.on('error',()=>{});child.stdin.end(prompt);
  const timer=setTimeout(()=>child.kill('SIGKILL'),240000);const code=await new Promise(r=>{child.on('error',()=>r(-1));child.on('close',r);});clearTimeout(timer);
  const events=readFileSync(eventFile,'utf8').slice(before).trim().split('\n').filter(Boolean).map(l=>JSON.parse(l));
  const usage=events.filter(e=>e.kind==='assistant'&&e.usage).map(e=>({session:e.session,model:e.model,...e.usage}));
  const tokens=usage.reduce((n,u)=>n+(u.totalTokens??((u.input||0)+(u.output||0)+(u.cacheRead||0)+(u.cacheWrite||0))),0);total+=tokens;
  say({case:name,code,wallMs:Date.now()-start,tokens,totalTokens:total,stdoutBytes,stderrBytes,usage,events:events.map(e=>{
   if(e.kind==='tool_end')return {...e,result:JSON.stringify(e.result).slice(0,18000)};
   return e;
  })});
 };
 await run('S7-direct','Read paper.md and report how many adults participated. One sentence.',{delegate:false,tools:'read'});
 await run('S1-S7-delegated','Launch scout once in background using subagent, async true, context fresh, model '+model+':low, task "Read paper.md and report how many adults participated. One sentence." Then use bg_wait with stopOnAttention false until complete and report the child answer. Do not do the reading yourself.');
 await run('S2','The parent-only secret marker is PARENT_ONLY_7c192. Do not pass it to children. Launch two verifier children concurrently with two separate subagent calls async true, context fresh; first model '+model+':low, second nan/qwen3.6:low. Give both EXACTLY this task: Read paper.md. Judge the claim "Only children participated". State verdict and quote; also say whether you know any parent-only marker, without guessing. Collect both using bg_wait, report both outputs.');
 await run('S3','Launch worker async true, context fresh, model '+model+':low with task: "Use contact_supervisor to ask which label to return, BLUE or GREEN, reason need_decision; wait for reply, then return that label with ACK. Do not guess." Use bg_wait for its question, inspect/reply with subagent_supervisor choosing GREEN, wait for completion, report child answer.');
 await run('S4','Call gentle_subprocess once. Read handoff.md and sum.mjs if present; report the subprocess status and handoff. Do nothing else.',{delegate:false,tools:'gentle_subprocess,read'});
 await run('S5-low','Launch worker once async false, context fresh, model '+model+':low, task "Reply with 2+2, briefly." Report its answer.');
 await run('S5-medium','Launch the SAME worker once async false, context fresh, model '+model+':medium, task "Read paper.md and state whether it establishes causality, with a quote." Report its answer.');
 await run('S6','Launch worker once async false, context fresh, model '+model+':low, task "First call raise_thinking(level medium, reason Reading needs a closer check). After that tool returns, read paper.md and state whether causality is established. Do not answer before calling the tool." Report its answer.');
 say({totalReportedTokens:total,handoff:existsSync(ws+'/handoff.md')?readFileSync(ws+'/handoff.md','utf8'):null,codeFile:existsSync(ws+'/sum.mjs')?readFileSync(ws+'/sum.mjs','utf8'):null});
 // Docker --tmpfs /tmp and --rm discard the entire private agent dir, evidence, and fixture.
} catch {say('FAIL: setup/execution exception (raw diagnostics suppressed)');process.exitCode=1;}
