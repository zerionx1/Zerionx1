// @vitest-environment node
import { expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { verifiedRelease } from "./release";
const read = (file: string) => readFile("public/downloads/" + file);
it("delivers the approved APK by default", async () => {
  expect((await verifiedRelease(read))?.rollback).toBe(false);
});
it("rolls the download back if the new package is corrupt", async () => {
  let first = true;
  const result = await verifiedRelease(async (file) => {
    if (first) {
      first = false;
      return Buffer.from("truncated");
    }
    return read(file);
  });
  expect(result?.rollback).toBe(true);
});
it("refuses a corrupt or missing pair of APKs", async () => {
  expect(await verifiedRelease(async () => Buffer.alloc(0))).toBeNull();
  expect(
    await verifiedRelease(async () => {
      throw Error();
    }),
  ).toBeNull();
});
