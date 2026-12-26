/**
 * A setting read from the environment: `KINQUIRIA_<NAME>`, else `GS_<NAME>`, the name it had before the
 * product was renamed, so that a set-up written with the old names still works.
 */
export function envSetting(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env[`KINQUIRIA_${name}`] ?? env[`GS_${name}`];
}
