import * as vscode from "vscode";
import { ExecuteCommandRequest, LanguageClient } from "vscode-languageclient/node";

import { changedViolations } from "./changedViolations";

interface GitExtension {
  getAPI(version: 1): {
    getRepository(uri: vscode.Uri): { diffWithHEAD(path: string): Promise<string> } | null;
  };
}

export async function reviewChangedLines() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const { document } = editor;
  const { uri, version } = document;
  if (document.isDirty || uri.scheme !== "file") {
    void vscode.window.showInformationMessage("Save a Python file before reviewing changed lines.");
    return;
  }
  try {
    const git = await vscode.extensions.getExtension<GitExtension>("vscode.git")?.activate();
    const repo = git?.getAPI(1).getRepository(uri);
    if (!repo) {
      void vscode.window.showInformationMessage(
        "Open a file in a Git repository to review changed lines.",
      );
      return;
    }
    const patch = await repo.diffWithHEAD(uri.fsPath);
    if (editor !== vscode.window.activeTextEditor || document.version !== version) return;
    const results = changedViolations(patch, vscode.languages.getDiagnostics(uri));
    if (!results.length) {
      void vscode.window.showInformationMessage("No current Ruff diagnostics on changed lines.");
      return;
    }
    const selected = await vscode.window.showQuickPick(results, {
      placeHolder: "Review Ruff diagnostics on changed lines",
      matchOnDescription: true,
    });
    if (!selected || editor !== vscode.window.activeTextEditor || document.version !== version)
      return;
    editor.selection = new vscode.Selection(selected.range.start, selected.range.end);
    editor.revealRange(selected.range);
  } catch {
    void vscode.window.showWarningMessage("Ruff could not compare the saved file with Git HEAD.");
  }
}

const ISSUE_TRACKER = "https://github.com/astral-sh/ruff/issues";

export async function executeAutofix(lsClient: LanguageClient, serverId: string) {
  await executeCommand(lsClient, `${serverId}.applyAutofix`);
}

export async function executeFormat(lsClient: LanguageClient, serverId: string) {
  await executeCommand(lsClient, `${serverId}.applyFormat`);
}

export async function executeOrganizeImports(lsClient: LanguageClient, serverId: string) {
  await executeCommand(lsClient, `${serverId}.applyOrganizeImports`);
}

async function executeCommand(lsClient: LanguageClient, command: string) {
  const textEditor = vscode.window.activeTextEditor;
  if (!textEditor) {
    return;
  }

  const textDocument = {
    uri: textEditor.document.uri.toString(),
    version: textEditor.document.version,
  };
  const params = {
    command,
    arguments: [textDocument],
  };

  await lsClient.sendRequest(ExecuteCommandRequest.type, params).then(undefined, async () => {
    vscode.window.showErrorMessage(
      `Failed to execute the command '${command}'. Please consider opening an issue at ${ISSUE_TRACKER} with steps to reproduce.`,
    );
  });
}

/**
 * Creates a debug information provider for the `ruff.printDebugInformation` command.
 *
 * This will open a new editor window with the debug information considering the active editor.
 */
export function createDebugInformationProvider(
  getClient: () => LanguageClient | undefined,
  serverId: string,
  context: vscode.ExtensionContext,
) {
  const contentProvider = new (class implements vscode.TextDocumentContentProvider {
    readonly uri = vscode.Uri.parse("ruff-server-debug://debug");
    readonly eventEmitter = new vscode.EventEmitter<vscode.Uri>();

    async provideTextDocumentContent(): Promise<string> {
      const lsClient = getClient();
      if (!lsClient) {
        return "";
      }
      const textEditor = vscode.window.activeTextEditor;
      const notebookEditor = vscode.window.activeNotebookEditor;
      const params = {
        command: `${serverId}.printDebugInformation`,
        arguments: [
          {
            textDocument: notebookEditor
              ? { uri: notebookEditor.notebook.uri.toString() }
              : textEditor
                ? { uri: textEditor.document.uri.toString() }
                : undefined,
          },
        ],
      };
      return await lsClient.sendRequest(ExecuteCommandRequest.type, params).then(
        (result) => {
          if (typeof result === "string") {
            return result;
          }
          // For older Ruff version, we don't return a string but log the information.
          return "";
        },
        async () => {
          vscode.window.showErrorMessage(
            `Failed to print debug information. Please consider opening an issue at ${ISSUE_TRACKER} with steps to reproduce.`,
          );
          return "";
        },
      );
    }

    get onDidChange(): vscode.Event<vscode.Uri> {
      return this.eventEmitter.event;
    }
  })();

  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider("ruff-server-debug", contentProvider),
  );

  return async () => {
    contentProvider.eventEmitter.fire(contentProvider.uri);
    const document = await vscode.workspace.openTextDocument(contentProvider.uri);
    const content = document.getText();

    // Show the document only if it has content.
    if (content.length > 0) {
      void (await vscode.window.showTextDocument(document, {
        viewColumn: vscode.ViewColumn.Two,
        preserveFocus: true,
      }));
    }
  };
}
