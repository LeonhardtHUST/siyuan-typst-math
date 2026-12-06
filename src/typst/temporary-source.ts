export type TemporarySourceCompiler = {
  addSource(path: string, source: string): void;
  unmapShadow(path: string): void;
};

export type TemporarySourceOperation<Result> = () => Result | Promise<Result>;

export class TemporarySourceCleanupError extends Error {
  readonly path: string;
  readonly operationFailure: unknown;
  readonly cleanupFailure: unknown;

  constructor(path: string, operationFailure: unknown, cleanupFailure: unknown) {
    super(`temporary source "${path}" could not be unmapped`);
    this.name = "TemporarySourceCleanupError";
    this.path = path;
    this.operationFailure = operationFailure;
    this.cleanupFailure = cleanupFailure;
  }
}

export async function withTemporarySource<Result>(
  compiler: TemporarySourceCompiler,
  path: string,
  source: string,
  operation: TemporarySourceOperation<Result>,
): Promise<Result> {
  compiler.addSource(path, source);
  let operationFailure: unknown = undefined;
  let operationFailed = false;
  try {
    return await operation();
  } catch (failure) {
    operationFailed = true;
    operationFailure = failure;
    throw failure;
  } finally {
    try {
      compiler.unmapShadow(path);
    } catch (cleanupFailure) {
      if (operationFailed) {
        throw new TemporarySourceCleanupError(path, operationFailure, cleanupFailure);
      }
      throw cleanupFailure;
    }
  }
}
