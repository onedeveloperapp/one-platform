import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { protectedCriterion, type ProtectedFactor } from "./hiring.ts";

const factorOf = (text: string): ProtectedFactor | null => protectedCriterion(text)?.factor ?? null;

describe("what a vacancy's criterion may not ask", () => {
  it("finds an age, in any of its forms", () => {
    for (const text of ["Até 30 anos", "Idade entre 25 e 35 anos", "de 25 a 35 anos", "Maior de 18 anos", "Idade", "Jovem e dinâmico", "Nascidos após 1995"]) {
      assert.equal(factorOf(text), "idade", text);
    }
    assert.deepEqual(protectedCriterion("Até 30 anos"), { factor: "idade", words: "ate 30 anos" });
  });

  it("leaves the years of experience and of the bar alone", () => {
    for (const text of [
      "10 anos de experiência",
      "No mínimo 10 anos de experiência em juizado",
      "Até 15 anos na advocacia",
      "Formada há mais de 10 anos",
      "2 anos de prática em consumidor",
    ]) {
      assert.equal(factorOf(text), null, text);
    }
  });

  it("finds sex, marital status, family, origin, race and colour", () => {
    assert.equal(factorOf("Sexo feminino"), "sexo");
    assert.equal(factorOf("Somente homens"), "sexo");
    assert.equal(factorOf("Mulher"), "sexo");
    assert.equal(factorOf("Gênero masculino"), "sexo");
    assert.equal(factorOf("Solteira"), "estado_civil");
    assert.equal(factorOf("Estado civil: casado"), "estado_civil");
    assert.equal(factorOf("Não ter filhos"), "situacao_familiar");
    assert.equal(factorOf("Não estar grávida"), "situacao_familiar");
    assert.equal(factorOf("Natural de São Paulo"), "origem");
    assert.equal(factorOf("Pessoa branca"), "raca_cor");
  });

  it("finds disability, rehabilitation, health, religion, politics, sexual orientation, looks and the photo", () => {
    assert.equal(factorOf("Sem deficiência"), "deficiencia");
    assert.equal(factorOf("Não estar em reabilitação profissional"), "reabilitacao");
    assert.equal(factorOf("Boa saúde"), "saude");
    assert.equal(factorOf("Sem doenças crônicas"), "saude");
    assert.equal(factorOf("Evangélico"), "religiao");
    assert.equal(factorOf("Sem filiação sindical"), "politica_sindicato");
    assert.equal(factorOf("Heterossexual"), "orientacao_sexual");
    assert.equal(factorOf("Boa aparência"), "aparencia");
    assert.equal(factorOf("Currículo com foto"), "foto");
  });

  it("reads a criterion about a subject the candidate knows as a subject, not as the candidate", () => {
    for (const text of [
      "Experiência em direito da pessoa com deficiência",
      "Atuação em violência de gênero",
      "Conhecimento em direito de família",
      "Prática em liberdade religiosa",
      "Experiência em direito à saúde",
    ]) {
      assert.equal(factorOf(text), null, text);
    }
    // An age or a photo is no subject, even there.
    assert.equal(factorOf("Experiência em juizado e até 30 anos"), "idade");
    assert.equal(factorOf("Experiência em audiências, com foto no currículo"), "foto");
  });

  it("lets the ordinary criteria of a law firm's vacancy pass", () => {
    for (const text of [
      "OAB ativa",
      "Prática em juizado",
      "Peças em direito do consumidor",
      "Excel",
      "Disponível para trabalhar em São Paulo",
      "Aprovado no exame da OAB",
      "Inglês intermediário",
      "Cidade de São Paulo",
      "",
    ]) {
      assert.equal(factorOf(text), null, text);
    }
    assert.equal(protectedCriterion(null), null);
  });
});
