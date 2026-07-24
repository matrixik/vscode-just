import * as vscode from 'vscode';

import { EXTENSION_NAME } from './const';
import {
  getJustExecutionEnv,
  getJustPath,
  workspaceRoot,
  workspaceRootUri,
} from './utils';

export interface TaskDefinition extends vscode.TaskDefinition {
  task: string;
  args?: string[];
}

export class TaskProvider implements vscode.TaskProvider {
  public constructor() {}

  public async provideTasks() {
    return [await getDefaultRecipeTask()];
  }

  public async resolveTask(_task: vscode.Task) {
    if (_task.definition.type !== EXTENSION_NAME) return undefined;

    const definition = _task.definition as TaskDefinition;
    const env = await getJustExecutionEnv(workspaceRootUri());

    return new vscode.Task(
      definition,
      _task.scope ?? vscode.TaskScope.Workspace,
      definition.label ?? 'Run recipe',
      definition.type,
      new vscode.ShellExecution(definition.task, definition.args ?? [], {
        cwd: workspaceRoot(),
        env,
      }),
    );
  }
}

export const getDefaultRecipeTask = async () => {
  const runDefaultRecipeTask = new vscode.Task(
    { type: EXTENSION_NAME, task: 'just' },
    vscode.TaskScope.Workspace,
    'Run default recipe',
    EXTENSION_NAME,
    new vscode.ShellExecution(getJustPath(), {
      cwd: workspaceRoot(),
      env: await getJustExecutionEnv(workspaceRootUri()),
    }),
  );
  runDefaultRecipeTask.presentationOptions = {
    showReuseMessage: false,
    close: false,
  };

  return runDefaultRecipeTask;
};
