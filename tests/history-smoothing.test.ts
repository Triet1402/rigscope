import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { smoothPoints, smoothingBuckets } from "../src/history/chart";

const point = (t: number, avg: number | null) => ({ t, min: avg, max: avg, avg });

test("smoothing averages neighbors and keeps the recorded envelope", () => {
  const points = [point(0, 0), point(10, 30), point(20, 0), point(30, 30), point(40, 0)];
  const smoothed = smoothPoints(points, 3, 10);
  assert.deepEqual(smoothed.map((item) => item.avg), [15, 10, 20, 10, 15]);
  assert.deepEqual(smoothed.map((item) => [item.min, item.max]), points.map((item) => [item.min, item.max]));
  assert.equal(smoothPoints(points, 1, 10), points);
  assert.equal(smoothingBuckets("off"), 1);
  assert.equal(smoothingBuckets("strong"), 15);
});

test("smoothing never averages across a null reading, an omitted bucket or a recorded gap", () => {
  const withNull = smoothPoints([point(0, 10), point(10, 10), point(20, null), point(30, 90), point(40, 90)], 3, 10);
  assert.deepEqual(withNull.map((item) => item.avg), [10, 10, null, 90, 90]);

  const omitted = smoothPoints([point(0, 10), point(10, 10), point(50, 90), point(60, 90)], 3, 10);
  assert.deepEqual(omitted.map((item) => item.avg), [10, 10, 90, 90]);

  const gapped = smoothPoints([point(0, 10), point(10, 10), point(20, 90), point(30, 90)], 3, 10,
    [{ fromMs: 12, toMs: 18, kind: "missing" }]);
  assert.deepEqual(gapped.map((item) => item.avg), [10, 10, 90, 90]);
});

test("the inspection tooltip says once that nothing is recorded instead of listing empty series", async () => {
  const bundle = await build({
    stdin: {
      contents: `import { renderToStaticMarkup } from 'react-dom/server';
        import { createElement } from 'react';
        import { ChartInspectionTooltip } from './src/components/history/chart-inspection';
        module.exports = (readings, smoothedOverMs) => renderToStaticMarkup(createElement(ChartInspectionTooltip, {
          id: 't', timeMs: 0, fraction: 0.2, unit: 'celsius', readings, smoothedOverMs,
        }));`,
      resolveDir: process.cwd(),
    },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", packages: "external",
  });
  const output = { exports: {} };
  new Function("require", "module", "exports", bundle.outputFiles[0]!.text)(createRequire(import.meta.url), output, output.exports);
  const render = output.exports as (readings: unknown[], smoothedOverMs: number | null) => string;

  const empty = render([{ key: "a", label: "Temperature", color: "red", point: null }], null);
  assert.match(empty, /Nothing recorded at this time/);
  assert.doesNotMatch(empty, /No reading|Recorded bucket average/);

  const smoothed = render([{ key: "a", label: "Temperature", color: "red", point: point(0, 62) }], 70_000);
  assert.match(smoothed, /Smoothed over/);
  assert.match(smoothed, /62/);
});
