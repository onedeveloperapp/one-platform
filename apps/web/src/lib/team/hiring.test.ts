import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { docxText } from "@/lib/team/docx-text";
import { criteriaProblems, maskedPhone, readCandidate, readHiring, readResumeOutput } from "@/lib/team/hiring";

const criteria = [
  { id: "c1", position: 1, text: "OAB ativa" },
  { id: "c2", position: 2, text: "Prática em juizado" },
  { id: "c3", position: 3, text: "Excel" },
];

describe("a vacancy's criteria by the rule vaga-v1 (0324)", () => {
  it("points at each criterion the selection may not ask, by its place, and lets the others pass", () => {
    expect(criteriaProblems(["OAB ativa", "Até 30 anos", "Prática em juizado", "Currículo com foto"])).toEqual([
      { index: 1, factor: "idade", words: "ate 30 anos" },
      { index: 3, factor: "foto", words: "foto" },
    ]);
    expect(criteriaProblems(["10 anos de experiência", "Experiência em direito da pessoa com deficiência"])).toEqual(
      [],
    );
  });
});

describe("what ONE read of a résumé (0324)", () => {
  it("keeps one mark per criterion of the vacancy, by its number, and no excerpt where nothing was said", () => {
    expect(
      readResumeOutput(
        {
          criterios: [
            { numero: 1, estado: "atendido", trecho: "  OAB/SP   456.789  " },
            { numero: 3, estado: "nao_informado", trecho: "algo" },
            { numero: 1, estado: "nao_atendido", trecho: "repetido" },
            { numero: 9, estado: "atendido", trecho: "de outra vaga" },
            { numero: 2, estado: "nota 9", trecho: "" },
          ],
          nota: 9,
        },
        criteria,
      ),
    ).toEqual([
      { criterionId: "c1", state: "met", excerpt: "OAB/SP 456.789" },
      { criterionId: "c3", state: "unknown", excerpt: "" },
    ]);
    expect(readResumeOutput(null, criteria)).toEqual([]);
  });

  it("reads a Word résumé as its text, paragraph by paragraph, and nothing else", () => {
    const document = `<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Juliana Reis</w:t></w:r></w:p><w:p><w:r><w:t>OAB/SP 456.789 &amp; juizado</w:t></w:r></w:p></w:body></w:document>`;
    const bytes = zipSync({
      "word/document.xml": strToU8(document),
      "word/media/image1.png": new Uint8Array([1, 2, 3]),
    });
    expect(docxText(bytes)).toBe("Juliana Reis\nOAB/SP 456.789 & juizado");
    expect(docxText(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("the vacancies as the database answers them (0324)", () => {
  it("reads each vacancy with its board, and the talent bank only for who manages the selection", () => {
    const data = readHiring({
      manages: false,
      vacancies: [
        {
          id: "v1",
          title: "Advogada ou advogado júnior",
          status: "open",
          token: "abcdefghijklmnopqrstuv",
          criteria,
          interviewers: ["u2"],
          candidates: [
            {
              id: "k1",
              name: "Juliana Reis",
              source: "site",
              stage: "triagem",
              reading: "read",
              marks: [{ position: 1, state: "met" }],
            },
            { id: "k2", name: "Sem etapa", stage: "outra" },
          ],
        },
      ],
      bank: null,
      people: null,
    })!;
    expect(data.vacancies[0].candidates.map((candidate) => candidate.id)).toEqual(["k1"]);
    expect(data.vacancies[0].token).toBe("abcdefghijklmnopqrstuv");
    expect(data.bank).toBeNull();
    expect(readHiring({ vacancies: "x" })).toBeNull();
  });

  it("reads a candidate, and shows a phone by its ends only", () => {
    const candidate = readCandidate({
      id: "k1",
      name: "Juliana Reis",
      stage: "triagem",
      source: "site",
      phone: "11999995678",
      marks: [{ id: "m1", position: 1, criterion: "OAB ativa", state: "met", excerpt: "OAB/SP 456.789", by_one: true }],
    })!;
    expect(candidate.marks[0].byOne).toBe(true);
    expect(maskedPhone(candidate.phone)).toBe("(11) 9****-5678");
    expect(maskedPhone("5511999995678")).toBe("(11) 9****-5678");
    expect(maskedPhone(null)).toBeNull();
  });
});
