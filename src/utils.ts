import * as path from 'node:path';

import * as os from 'os';
import * as vscode from 'vscode';

import { EXTENSION_NAME, SETTINGS } from './const';
import { getLogger } from './logger';

const LOGGER = getLogger();

const PYTHON_EXTENSION_ID = 'ms-python.python';
const PYTHON_ENVS_EXTENSION_ID = 'ms-python.vscode-python-envs';

type PythonEnvironmentPath = {
  readonly path: string;
};

type PythonResolvedEnvironment = {
  readonly executable?: {
    readonly uri?: vscode.Uri;
  };
};

type PythonExtensionApi = {
  readonly ready?: Promise<void>;
  readonly environments?: {
    getActiveEnvironmentPath(
      resource?: vscode.Uri | vscode.WorkspaceFolder,
    ): PythonEnvironmentPath | undefined;
    resolveEnvironment(
      environment: PythonEnvironmentPath | string,
    ): Promise<PythonResolvedEnvironment | undefined>;
  };
};

type EnvironmentVariables = Record<string, string | null | undefined>;

type PythonEnvsEnvironment = {
  readonly environmentPath?: vscode.Uri;
  readonly execInfo?: {
    readonly run?: {
      readonly executable?: string;
    };
    readonly activatedRun?: {
      readonly executable?: string;
    };
  };
  readonly sysPrefix?: string;
};

type PythonEnvsExtensionApi = {
  getEnvironmentVariables?(
    resource?: vscode.Uri,
  ): EnvironmentVariables | Promise<EnvironmentVariables>;
  getEnvironment?(resource?: vscode.Uri): Promise<PythonEnvsEnvironment | undefined>;
};

export type ExecutionEnv = Record<string, string>;

export const showErrorWithLink = (message: string) => {
  const outputButton = 'Output';
  vscode.window
    .showErrorMessage(message, outputButton)
    .then((selection) => selection === outputButton && LOGGER.show());
};

export const workspaceRoot = (): string => {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  return workspaceFolder ? workspaceFolder.uri.fsPath : os.homedir();
};

export const workspaceRootUri = (): vscode.Uri | undefined =>
  vscode.workspace.workspaceFolders?.[0]?.uri;

export const getJustExecutionEnv = async (
  resource?: vscode.Uri,
): Promise<ExecutionEnv> => {
  const env = getProcessEnv();
  const scopedResource = resource ?? workspaceRootUri();
  const pythonEnvsEnv = await getPythonEnvsExecutionEnv(scopedResource, env);
  if (pythonEnvsEnv) return pythonEnvsEnv;

  const pythonBinDir = await getActivePythonBinDir(scopedResource);

  return pythonBinDir ? prependPath(env, pythonBinDir) : env;
};

export const mergeEnvironmentVariables = (
  env: ExecutionEnv,
  variables: EnvironmentVariables,
): ExecutionEnv => {
  const nextEnv = { ...env };

  for (const [key, value] of Object.entries(variables)) {
    if (value === null || value === undefined) continue;

    const envKey =
      Object.keys(nextEnv).find(
        (candidate) => candidate.toLowerCase() === key.toLowerCase(),
      ) ?? key;
    nextEnv[envKey] = value;
  }

  return nextEnv;
};

export const prependPath = (env: ExecutionEnv, directory: string): ExecutionEnv => {
  const nextEnv = { ...env };
  const pathKey =
    Object.keys(nextEnv).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
  const currentPath = nextEnv[pathKey] ?? '';
  const entries = currentPath ? currentPath.split(path.delimiter) : [];

  if (entries.includes(directory)) return nextEnv;

  nextEnv[pathKey] = entries.length
    ? [directory, ...entries].join(path.delimiter)
    : directory;

  return nextEnv;
};

const getProcessEnv = (): ExecutionEnv =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );

const getPythonEnvsExecutionEnv = async (
  resource: vscode.Uri | undefined,
  env: ExecutionEnv,
): Promise<ExecutionEnv | undefined> => {
  const pythonEnvsExtension = vscode.extensions.getExtension<PythonEnvsExtensionApi>(
    PYTHON_ENVS_EXTENSION_ID,
  );
  if (!pythonEnvsExtension) return undefined;

  try {
    const pythonEnvsApi = pythonEnvsExtension.isActive
      ? pythonEnvsExtension.exports
      : await pythonEnvsExtension.activate();

    const environment = await pythonEnvsApi.getEnvironment?.(resource);
    if (!environment) {
      LOGGER.warning(
        `Python Environments extension returned no environment for ${resource?.fsPath ?? 'workspace'}; falling back to Python extension API.`,
      );
      return undefined;
    }

    const pythonPath =
      environment.execInfo?.run?.executable ??
      environment.execInfo?.activatedRun?.executable ??
      environment.environmentPath?.fsPath ??
      environment.sysPrefix;
    if (!pythonPath) {
      LOGGER.warning(
        `Python Environments extension returned an environment without an executable for ${resource?.fsPath ?? 'workspace'}; falling back to Python extension API.`,
      );
      return undefined;
    }

    const envVariables = await pythonEnvsApi.getEnvironmentVariables?.(resource);
    const mergedEnv = envVariables ? mergeEnvironmentVariables(env, envVariables) : env;
    const pythonBinDir = getPythonBinDir(pythonPath);
    const executionEnv = prependPath(mergedEnv, pythonBinDir);

    LOGGER.info(
      `Resolved Python Environments executable for just: resource=${resource?.fsPath ?? 'workspace'}; executable=${pythonPath}; bin=${pythonBinDir}`,
    );

    return executionEnv;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    LOGGER.warning(
      `Could not resolve Python Environments executable: ${message}; falling back to Python extension API.`,
    );
  }

  return undefined;
};

const getActivePythonBinDir = async (
  resource?: vscode.Uri,
): Promise<string | undefined> => {
  const pythonExtension =
    vscode.extensions.getExtension<PythonExtensionApi>(PYTHON_EXTENSION_ID);
  if (!pythonExtension) {
    LOGGER.warning('Python extension not found; using existing PATH for just.');
    return undefined;
  }

  try {
    const pythonApi = pythonExtension.isActive
      ? pythonExtension.exports
      : await pythonExtension.activate();
    await pythonApi.ready;

    if (!pythonApi.environments) {
      LOGGER.warning(
        'Python extension has no environments API; using existing PATH for just.',
      );
      return undefined;
    }

    const activeEnvironmentPath =
      pythonApi.environments.getActiveEnvironmentPath(resource);
    if (!activeEnvironmentPath) {
      LOGGER.warning(
        `Python extension returned no active environment for ${resource?.fsPath ?? 'workspace'}; using existing PATH for just.`,
      );
      return undefined;
    }

    const activeEnvironment =
      await pythonApi.environments.resolveEnvironment(activeEnvironmentPath);
    const pythonPath =
      activeEnvironment?.executable?.uri?.fsPath ?? activeEnvironmentPath.path;

    const pythonBinDir = getPythonBinDir(pythonPath);
    LOGGER.info(
      `Resolved Python environment for just: active=${activeEnvironmentPath.path}; executable=${activeEnvironment?.executable?.uri?.fsPath ?? 'unresolved'}; bin=${pythonBinDir}`,
    );

    return pythonBinDir;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    LOGGER.warning(`Could not resolve Python environment: ${message}`);
    return undefined;
  }
};

export const getPythonBinDir = (pythonPath: string): string => {
  const basename = path.basename(pythonPath).toLowerCase();
  if (/^python(?:\d+(?:\.\d+)*)?(?:\.exe)?$/.test(basename)) {
    return path.dirname(pythonPath);
  }

  return path.join(pythonPath, process.platform === 'win32' ? 'Scripts' : 'bin');
};

export const getJustPath = (): string => {
  return (
    (vscode.workspace
      .getConfiguration(EXTENSION_NAME)
      .get(SETTINGS.justPath) as string) || 'just'
  );
};
