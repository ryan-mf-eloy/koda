import type { AnyToolSpec } from '../registry/spec';
import type { FileToolDeps } from './common';
import { listDirTool, searchFilesTool } from './list';
import { readFileTool, readToolOutputTool } from './read';
import { deletePathTool, movePathTool } from './tree';
import { editFileTool, writeFileTool } from './write';

/** The `files` group of L08 §5.10 (`read_attachment` arrives with L14, M5). */
export function fileTools(deps: FileToolDeps): AnyToolSpec[] {
  return [
    readFileTool(deps),
    listDirTool(),
    searchFilesTool(),
    writeFileTool(deps),
    editFileTool(deps),
    movePathTool(deps),
    deletePathTool(),
    readToolOutputTool(deps),
  ];
}

export { createReadLedger, type ReadLedger, type FileToolDeps } from './common';
