import { test, expect } from "bun:test";
import { echo } from "../../src/echo.ts";
test("echo empty -> length 0", () => expect(echo("")).toEqual({ echo: "", length: 0 }));
test("echo hello -> length 5", () => expect(echo("hello")).toEqual({ echo: "hello", length: 5 }));
