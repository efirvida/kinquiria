import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectLanguage, UNDETERMINED } from "./language.js";

describe("detectLanguage", () => {
  const cases: [string, string][] = [
    ["Adaptive refinement reduces the error near singularities in elliptic problems.", "en"],
    ["Los generadores de mallas adaptativas reducen el error cerca de las singularidades.", "es"],
    [
      "Les méthodes spectrales convergent de manière exponentielle pour les fonctions analytiques.",
      "fr",
    ],
    [
      "Die adaptive Gitterverfeinerung verringert den Fehler in der Nähe von Singularitäten deutlich.",
      "de",
    ],
    [
      "Os métodos espectrais convergem exponencialmente para funções analíticas em domínios simples.",
      "pt",
    ],
  ];
  for (const [text, expected] of cases)
    it(`reads ${expected}`, () => assert.equal(detectLanguage(text), expected));
  it("does not guess on text too short to tell", () => {
    assert.equal(detectLanguage("Meshes"), UNDETERMINED);
    assert.equal(detectLanguage("   "), UNDETERMINED);
  });
});
