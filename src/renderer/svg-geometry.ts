export type SvgViewBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type SvgRectInput = SvgViewBox | null | undefined;

function assertValidViewBox(viewBox: SvgViewBox): void {
  if (viewBox === null || viewBox === undefined || typeof viewBox !== "object") {
    throw new TypeError("viewBox must be a finite rectangle object");
  }
  if (!Number.isFinite(viewBox.x) || !Number.isFinite(viewBox.y)) {
    throw new RangeError("viewBox origin must be finite");
  }
  if (!Number.isFinite(viewBox.width) || viewBox.width <= 0) {
    throw new RangeError("viewBox width must be a finite positive number");
  }
  if (!Number.isFinite(viewBox.height) || viewBox.height <= 0) {
    throw new RangeError("viewBox height must be a finite positive number");
  }
}

function hasUsableInkBounds(inkBounds: SvgRectInput): inkBounds is SvgViewBox {
  if (inkBounds === null || inkBounds === undefined || typeof inkBounds !== "object") {
    return false;
  }
  if (!Number.isFinite(inkBounds.x) || !Number.isFinite(inkBounds.y)) {
    return false;
  }
  if (!Number.isFinite(inkBounds.width) || inkBounds.width <= 0) {
    return false;
  }
  if (!Number.isFinite(inkBounds.height) || inkBounds.height <= 0) {
    return false;
  }
  return true;
}

export function expandViewBoxToInk(viewBox: SvgViewBox, inkBounds?: SvgRectInput): SvgViewBox {
  assertValidViewBox(viewBox);
  const viewRight = viewBox.x + viewBox.width;
  const viewBottom = viewBox.y + viewBox.height;
  if (!Number.isFinite(viewRight) || !Number.isFinite(viewBottom)) {
    throw new RangeError("viewBox edge addition overflowed");
  }
  const originalViewBox: SvgViewBox = {
    x: viewBox.x,
    y: viewBox.y,
    width: viewBox.width,
    height: viewBox.height,
  };
  if (!hasUsableInkBounds(inkBounds)) {
    return originalViewBox;
  }
  const inkRight = inkBounds.x + inkBounds.width;
  const inkBottom = inkBounds.y + inkBounds.height;
  if (!Number.isFinite(inkRight) || !Number.isFinite(inkBottom)) {
    throw new RangeError("ink edge addition overflowed");
  }
  const unionLeft = Math.min(viewBox.x, inkBounds.x);
  const unionTop = Math.min(viewBox.y, inkBounds.y);
  const unionRight = Math.max(viewRight, inkRight);
  const unionBottom = Math.max(viewBottom, inkBottom);
  const unionWidth = unionRight - unionLeft;
  const unionHeight = unionBottom - unionTop;
  if (!Number.isFinite(unionWidth) || !Number.isFinite(unionHeight)) {
    throw new RangeError("expanded viewBox dimensions are not finite");
  }
  if (unionWidth <= 0 || unionHeight <= 0) {
    throw new RangeError("expanded viewBox dimensions must be positive");
  }
  return {
    x: unionLeft,
    y: unionTop,
    width: unionWidth,
    height: unionHeight,
  };
}
