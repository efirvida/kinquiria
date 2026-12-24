import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseVocabularyFile, VocabularyFileError } from "./vocabulary-file.js";

const FATIGUE = { code: "74A45", label: "Fatigue", others: ["Material fatigue", "Fatiga"] };

describe("a controlled vocabulary in a file", () => {
  it("SKOS as RDF/XML: typed nodes and plain descriptions, languages, entities and the name of the scheme", () => {
    const read = parseVocabularyFile(
      "msc.rdf",
      `<?xml version="1.0"?>
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:s="http://www.w3.org/2004/02/skos/core#"
               xmlns:dct="http://purl.org/dc/terms/">
        <s:ConceptScheme rdf:about="urn:msc"><dct:title xml:lang="en">MSC2020</dct:title></s:ConceptScheme>
        <!-- <s:Concept rdf:about="urn:no"><s:prefLabel>No</s:prefLabel></s:Concept> -->
        <s:Concept rdf:about="urn:1">
          <s:prefLabel xml:lang="es">Fatiga</s:prefLabel>
          <s:prefLabel xml:lang="en">Fatigue [See also 74R20]</s:prefLabel>
          <s:altLabel xml:lang="en">Material fatigue</s:altLabel>
          <s:notation>74A45</s:notation>
          <s:broader rdf:resource="urn:2"/>
          <s:related><s:Concept rdf:about="urn:3"><s:prefLabel>Creep</s:prefLabel></s:Concept></s:related>
        </s:Concept>
        <rdf:Description rdf:about="urn:2">
          <rdf:type rdf:resource="http://www.w3.org/2004/02/skos/core#Concept"/>
          <s:prefLabel>Fracture &amp; damage &#x2013; solids</s:prefLabel>
        </rdf:Description>
      </rdf:RDF>`,
    );
    assert.equal(read.title, "MSC2020");
    assert.deepEqual(read.subjects.map((s) => s.label).sort(), [
      "Creep",
      "Fatigue",
      "Fracture & damage – solids",
    ]);
    const { others, ...fatigue } = read.subjects.find((s) => s.code === "74A45") ?? {
      others: [],
    };
    assert.deepEqual(fatigue, { code: "74A45", label: "Fatigue" });
    assert.deepEqual([...others].sort(), ["Fatiga", "Material fatigue"]);
  });

  it("SKOS as Turtle and as N-Triples", () => {
    const turtle = parseVocabularyFile(
      "topics.ttl",
      `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
       PREFIX t: <https://x.org/>
       # a comment "with" things.
       t:scheme a skos:ConceptScheme ; skos:prefLabel "Topics"@en .
       t:1 a skos:Concept ;
         skos:prefLabel "Fatiga"@es, "Fatigue"@en ;
         skos:altLabel """Material fatigue"""@en ;
         skos:broader [ skos:prefLabel "Not a name of it" ] ;
         skos:notation "74A45"^^t:code .
       t:2 skos:prefLabel "W\\u00f6hler curve" .`,
    );
    assert.equal(turtle.title, "Topics");
    assert.deepEqual(turtle.subjects, [
      { code: "74A45", label: "Fatigue", others: ["Fatiga", "Material fatigue"] },
      { label: "Wöhler curve", others: [] },
    ]);
    const triples = parseVocabularyFile(
      "topics.nt",
      `<https://x.org/1> <http://www.w3.org/2004/02/skos/core#prefLabel> "Fatigue"@en .\n<https://x.org/1> <http://www.w3.org/2004/02/skos/core#altLabel> "Material fatigue" .`,
    );
    assert.deepEqual(triples.subjects, [{ label: "Fatigue", others: ["Material fatigue"] }]);
  });

  it("a table, whatever its separator: the name, the code and the synonyms, and never the related words", () => {
    assert.deepEqual(
      parseVocabularyFile(
        "msc.csv",
        "Code\tText\tSynonyms\n74A45\tFatigue\tMaterial fatigue; Fatiga\n00-XX\t\t\n",
      ).subjects,
      [FATIGUE],
    );
    assert.deepEqual(
      parseVocabularyFile(
        "topics.csv",
        'topic_id,topic_name,keywords\n10001,"Fatigue, general","crack; load"\n',
      ).subjects,
      [{ code: "10001", label: "Fatigue, general", others: [] }],
    );
  });

  it("anything else is refused in words", () => {
    assert.throws(() => parseVocabularyFile("a.csv", "x,y\n1,2\n"), VocabularyFileError);
    assert.throws(() => parseVocabularyFile("a.csv", "name\n"), /no subject/);
    assert.throws(() => parseVocabularyFile("a.rdf", "<?xml version='1.0'?><html/>"), /no subject/);
  });
});
