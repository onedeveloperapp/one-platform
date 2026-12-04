import assert from "node:assert/strict";
import test from "node:test";

import { areaCodeOf, chooseColleague, cityKey, stateOfPhone } from "./referral.ts";

// Invented colleagues and phones.
const RENATA = { id: "renata", city: "Goiânia", state: "GO" };
const TIAGO = { id: "tiago", city: "Brasília", state: "DF" };
const SILVIA = { id: "silvia", city: "Anápolis", state: "GO" };

test("the area code of a phone as WhatsApp writes it and as a person types it", () => {
  assert.equal(areaCodeOf("5562999990000", true), "62");
  assert.equal(areaCodeOf("(61) 3333-0000"), "61");
  assert.equal(areaCodeOf("62999990000"), "62");
  assert.equal(
    areaCodeOf("14155550000", true),
    null,
    "a WhatsApp number of another country has no Brazilian area code",
  );
  assert.equal(areaCodeOf("5520999990000", true), null, "a code no state is numbered in");
  assert.equal(areaCodeOf(""), null);
});

test("the state an area code is numbered in", () => {
  assert.equal(stateOfPhone("5562999990000", true), "GO");
  assert.equal(stateOfPhone("5561999990000", true), "DF");
  assert.equal(stateOfPhone("(11) 99999-0000"), "SP");
  assert.equal(stateOfPhone("5599999990000", true), "MA");
  assert.equal(stateOfPhone(null), null);
});

test("a city's name compared as people write it", () => {
  assert.equal(cityKey("Goiânia"), cityKey("goiania"));
  assert.equal(cityKey("  São  Paulo "), "sao paulo");
});

test("the colleague of the city the person said comes first", () => {
  assert.deepEqual(chooseColleague([RENATA, SILVIA], { city: "anapolis", whatsapp: "5562999990000" }), {
    colleague: SILVIA,
    chosenBy: "city",
  });
});

test("with no city, or none of it, the one of the state of the person's phone", () => {
  assert.deepEqual(chooseColleague([RENATA, TIAGO], { whatsapp: "5561999990000" }), {
    colleague: TIAGO,
    chosenBy: "state",
  });
  assert.deepEqual(chooseColleague([TIAGO, RENATA], { city: "Recife", whatsapp: "5562999990000" }), {
    colleague: RENATA,
    chosenBy: "state",
  });
});

test("with neither, the first of the firm's list", () => {
  assert.deepEqual(chooseColleague([TIAGO, RENATA], { whatsapp: "14155550000" }), {
    colleague: TIAGO,
    chosenBy: "first",
  });
  assert.deepEqual(chooseColleague([TIAGO, RENATA], { whatsapp: "5511999990000" }), {
    colleague: TIAGO,
    chosenBy: "first",
  });
  assert.deepEqual(chooseColleague([RENATA], {}), { colleague: RENATA, chosenBy: "first" });
});

test("no colleague, no referral", () => {
  assert.equal(chooseColleague([], { city: "Goiânia" }), null);
});
