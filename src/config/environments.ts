/**
 * Environment resolution.
 *
 * The target environment is selected with the TEST_ENV variable (default: "local").
 * Base URLs are resolved from environment variables by convention, most specific first:
 *
 *   <SYSTEM>_<ENV>_BASE_URL   e.g. PC_QA_BASE_URL=https://pc.qa.example.com/pc
 *   <SYSTEM>_BASE_URL         e.g. PC_BASE_URL=http://localhost:8180/pc
 *
 * A system with no resolvable base URL is considered "not deployed" in that
 * environment; tests requesting its fixture fail fast with a clear message.
 */

export type SystemId = 'pc' | 'cc' | 'bc' | 'sf';

export const ALL_SYSTEMS: SystemId[] = ['pc', 'cc', 'bc', 'sf'];

export interface SystemConfig {
  id: SystemId;
  baseUrl: string;
}

export interface EnvironmentConfig {
  name: string;
  systems: Partial<Record<SystemId, SystemConfig>>;
}

function resolveSystem(id: SystemId, envName: string): SystemConfig | undefined {
  const prefix = id.toUpperCase();
  const baseUrl =
    process.env[`${prefix}_${envName.toUpperCase()}_BASE_URL`] ??
    process.env[`${prefix}_BASE_URL`];
  return baseUrl ? { id, baseUrl } : undefined;
}

export function getEnvironment(): EnvironmentConfig {
  const name = process.env.TEST_ENV ?? 'local';
  const systems: EnvironmentConfig['systems'] = {};
  for (const id of ALL_SYSTEMS) {
    const config = resolveSystem(id, name);
    if (config) systems[id] = config;
  }
  return { name, systems };
}

export function requireSystem(env: EnvironmentConfig, id: SystemId): SystemConfig {
  const config = env.systems[id];
  if (!config) {
    throw new Error(
      `System "${id}" is not configured for environment "${env.name}". ` +
        `Set ${id.toUpperCase()}_${env.name.toUpperCase()}_BASE_URL or ${id.toUpperCase()}_BASE_URL.`,
    );
  }
  return config;
}
