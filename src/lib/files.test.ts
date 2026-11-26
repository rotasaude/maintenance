import { describe, expect, it } from "vitest";
import { fileTooLarge, readFileBase64 } from "./files";

describe("readFileBase64", () => {
  it("devolve o base64 puro, sem o prefixo data:", async () => {
    expect(await readFileBase64(new File([ "abc" ], "a.obm"))).toBe("YWJj");
  });

  it("arquivo vazio dá string vazia", async () => {
    expect(await readFileBase64(new File([], "a.obm"))).toBe("");
  });
});

describe("fileTooLarge", () => {
  it("igual ao teto passa; um byte acima não", () => {
    expect(fileTooLarge(new File([ "abc" ], "a"), 3)).toBe(false);
    expect(fileTooLarge(new File([ "abcd" ], "a"), 3)).toBe(true);
  });
});
