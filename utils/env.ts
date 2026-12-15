import fs from 'node:fs';
import path from 'node:path';

/**
 * Loads variables from .env (if present) into process.env.
 * Variables already set in the environment (e.g. in CI) win over .env.
 * Values are never logged; errors name the variable only.
 */
const envFile = path.resolve(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

/** Returns the variable's value, or throws a clear error naming the missing variable. */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(
      `Missing required environment variable ${name}. ` +
        `Set it in .env (see .env.example) or in the environment.`,
    );
  }
  return value;
}

/** Each variable is checked when it is first read, so a run fails only on what it actually uses. */
export const env = {
  get BASE_URL() {
    return requireEnv('BASE_URL');
  },
  get ROS_USERNAME() {
    return requireEnv('ROS_USERNAME');
  },
  get ROS_PASSWORD() {
    return requireEnv('ROS_PASSWORD');
  },
  /** Access ID field on the sign-in page. Key name in .env is Access_Id. */
  get ACCESS_ID() {
    return requireEnv('Access_Id');
  },
  get AZURE_DEVOPS_ORG() {
    return requireEnv('AZURE_DEVOPS_ORG');
  },
  get AZURE_DEVOPS_PROJECT() {
    return requireEnv('AZURE_DEVOPS_PROJECT');
  },
  get AZURE_DEVOPS_PAT() {
    return requireEnv('AZURE_DEVOPS_PAT');
  },
};
