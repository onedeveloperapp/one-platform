/**
 * The panel beside the court's screen (version 0.2): the lawyer links the extension to their ONE account with the code
 * ONE showed them, sees the batches they approved in ONE for their extension, and starts one on the court's tab where
 * they are logged in with their own login. ONE then files the batch there (`runBatch`): the panel says what it does,
 * asks the lawyer's word before the first button that may send while ONE learns the system, and pauses for what only
 * the lawyer can do. Below, the diagnosis of version 0.1: mapping a screen to a file, never sent by itself.
 *
 * Its words follow the product's rules: plain Portuguese, no dash, no exclamation.
 */
import { chromeApi, type ChromeTab } from "./chrome";
import { tabDriver } from "./driver";

import { WORK_LOCK } from "@/lib/court-extension/background-lookups";
import { type BatchRunEnd, runBatch, type RunPanel } from "@/lib/court-extension/batch-run";
import { COURT_SYSTEMS, courtSystemNames, courtSystemOf } from "@/lib/court-extension/capture";
import { type LookupPanel, type LookupsRunEnd, runLookups } from "@/lib/court-extension/lookup-run";
import { oneApi } from "@/lib/court-extension/one-api";
import type {
  ExtensionBatch,
  ExtensionFile,
  ExtensionFiling,
  ExtensionLookup,
  ExtensionLookupOwed,
  ExtensionSituation,
  ExtensionSystem,
} from "@/lib/filing-ways/extension-protocol";

/** ONE's address and this extension's version, written by `build.mjs`. */
declare const __ONE_URL__: string;
declare const __ONE_VERSION__: string;

const ext = chromeApi();

type Link = { token: string; lawyer: string; firm: string };
let link: Link | null = null;

const api = oneApi(
  __ONE_URL__,
  () => link?.token ?? null,
  (url, init) => fetch(url, init),
  __ONE_VERSION__,
);

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const VIEWS = ["loading", "link", "home", "run", "end"] as const;
type View = (typeof VIEWS)[number];

function show(view: View) {
  for (const name of VIEWS) element(`view-${name}`).hidden = name !== view;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** A lawsuit's twenty digits as the CNJ writes them. */
const cnjOf = (digits: string | null) =>
  digits && digits.length === 20
    ? `${digits.slice(0, 7)}-${digits.slice(7, 9)}.${digits.slice(9, 13)}.${digits.slice(13, 14)}.${digits.slice(14, 16)}.${digits.slice(16)}`
    : null;

const caseName = (filing: ExtensionFiling) =>
  [filing.caseSeq ? `Caso ${filing.caseSeq}` : "Ação", filing.client].filter(Boolean).join(" · ");

// ---------- Linking ----------

const LINK_KEY = "oneLink";

async function loadLink(): Promise<Link | null> {
  const stored = (await ext.storage.local.get(LINK_KEY))[LINK_KEY] as Partial<Link> | undefined;
  return stored?.token ? { token: stored.token, lawyer: stored.lawyer ?? "", firm: stored.firm ?? "" } : null;
}

async function forget(said: string) {
  link = null;
  await ext.storage.local.remove(LINK_KEY);
  element("link-said").textContent = said;
  show("link");
}

element("link-go").addEventListener("click", async () => {
  const button = element<HTMLButtonElement>("link-go");
  const code = element<HTMLInputElement>("link-code").value;
  button.disabled = true;
  element("link-said").textContent = "Ligando.";
  const answer = await api.link(code, "Chrome");
  button.disabled = false;
  if (!answer.ok) {
    element("link-said").textContent =
      answer.error === "invalid_code"
        ? "Este código não vale: ele pode ter passado dos 10 minutos. Peça outro em ONE."
        : "Não deu para falar com o ONE agora. Confira sua conexão e tente de novo.";
    return;
  }
  link = answer.value;
  await ext.storage.local.set({ [LINK_KEY]: link });
  element<HTMLInputElement>("link-code").value = "";
  element("link-said").textContent = "";
  await loadHome();
});

// ---------- The batches ----------

async function activeTab(): Promise<ChromeTab | null> {
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

const hostOf = (tab: ChromeTab | null) => {
  try {
    return tab?.url ? new URL(tab.url).host : "";
  } catch {
    return "";
  }
};

function batchBox(batch: ExtensionBatch): HTMLElement {
  const box = document.createElement("div");
  box.className = "box";
  const title = document.createElement("h2");
  title.textContent = batch.system.name;
  const count = document.createElement("p");
  count.textContent =
    batch.left === batch.packages
      ? plural(batch.packages, "ação para protocolar", "ações para protocolar")
      : `${plural(batch.left, "ação falta", "ações faltam")} de ${batch.packages}`;
  box.append(title, count);
  if (batch.learning) {
    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = `O ONE ainda aprende o ${batch.system.name}: cada ação para antes de enviar, para você confirmar.`;
    box.append(note);
  }
  if (batch.status === "awaiting_confirmation" || batch.status === "running") {
    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = "Este lote parou no meio de um protocolo. Pare o lote em ONE, em Protocolo, e aprove de novo.";
    box.append(note);
    return box;
  }
  const row = document.createElement("div");
  row.className = "row";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "primary";
  button.textContent = "Protocolar";
  button.addEventListener("click", () => void startBatch(batch));
  row.append(button);
  box.append(row);
  return box;
}

async function loadHome(said = "") {
  show("loading");
  const answer = await api.situation();
  if (!answer.ok) {
    if (answer.error === "invalid_token" || answer.error === "missing_token") {
      await forget("A extensão foi desligada da sua conta. Ligue de novo com um código novo.");
      return;
    }
    show("home");
    element("home-who").textContent = link ? `Ligada a ${[link.lawyer, link.firm].filter(Boolean).join(" · ")}` : "";
    element("home-batches").replaceChildren();
    element("home-said").textContent = "Não deu para falar com o ONE agora. Confira sua conexão e toque em Atualizar.";
    return;
  }
  const { lawyer, firm, batches } = answer.value;
  element("home-who").textContent = `Ligada a ${[lawyer, firm].filter(Boolean).join(" · ")}`;
  showVersion(answer.value);
  await showAlone(answer.value);
  showLookups(answer.value.lookups ?? []);
  const list = element("home-batches");
  list.replaceChildren();
  if (answer.value.outdated === true) {
    // The lists come empty to an extension below the least version: the box above says why.
  } else if (batches.length === 0) {
    const empty = document.createElement("p");
    empty.textContent =
      "Nenhum lote para protocolar. Aprove os pacotes prontos em ONE, em Protocolo, e eles aparecem aqui.";
    list.append(empty);
  } else {
    for (const batch of batches) list.append(batchBox(batch));
  }
  element("home-said").textContent = said;
  show("home");
  await lookUpOnOpening(answer.value.lookups ?? []);
}

// ---------- Its version, and the lookups alone (version 0.6, 0317) ----------

/**
 * The version of this extension, and the box that says how to update it when ONE gives it no more work: extracted in
 * the same folder over its files (a new folder is another extension, with no link), then reloaded on its card in
 * chrome://extensions (Chrome reads an extension loaded by hand again only then, or when it restarts).
 */
function showVersion(situation: ExtensionSituation) {
  const current = situation.current ?? null;
  element("home-version").textContent =
    `Versão ${__ONE_VERSION__}` +
    (current && current !== __ONE_VERSION__ && situation.outdated !== true
      ? ` · a versão ${current} já está em ONE`
      : "");
  const box = element("home-outdated");
  box.hidden = situation.outdated !== true;
  if (situation.outdated !== true) return;
  element("home-outdated-title").textContent = `Esta extensão está desatualizada (versão ${__ONE_VERSION__}).`;
  element("home-outdated-text").textContent =
    `O ONE só entrega lotes e procuras à versão ${situation.minimum ?? current ?? "nova"} ou mais nova. ` +
    `Baixe a versão ${current ?? "nova"} em ONE, em Configurações, Protocolo nos tribunais. Extraia o arquivo na mesma ` +
    "pasta da primeira vez, substituindo os arquivos, e aperte o botão de recarregar no cartão da extensão, em " +
    "chrome://extensions. A ligação com a sua conta continua.";
}

/** What the last lookup alone came to, as the background keeps it. */
type AloneLast = {
  at?: string;
  system?: string;
  found?: number;
  notFound?: number;
  unclear?: number;
  stopped?: string | null;
};

const momentBr = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

const ALONE_ON = "O ONE procura sozinho quando há uma ação para conferir e você está logado no sistema do tribunal.";
const ALONE_OFF = "Desligada: o ONE só procura quando você abre este painel no sistema do tribunal.";

/** The lawyer's choice of the lookups alone, and the last one, said beside it. */
async function showAlone(situation: ExtensionSituation) {
  element("home-alone").hidden = situation.outdated === true || typeof situation.background !== "boolean";
  element<HTMLInputElement>("home-alone-on").checked = situation.background !== false;
  const last = (await ext.storage.local.get("oneBackgroundLast"))["oneBackgroundLast"] as AloneLast | undefined;
  if (situation.background === false || !last?.at || !last.system) {
    element("home-alone-last").textContent = situation.background === false ? ALONE_OFF : ALONE_ON;
    return;
  }
  const what = [
    last.found ? plural(last.found, "ação encontrada", "ações encontradas") : "",
    last.notFound ? plural(last.notFound, "ação não apareceu", "ações não apareceram") : "",
    last.unclear
      ? plural(last.unclear, "ação com mais de um processo parecido", "ações com mais de um processo parecido")
      : "",
    last.stopped ? "parou antes do fim, e o que falta espera este painel" : "",
  ].filter(Boolean);
  element("home-alone-last").textContent =
    `Última procura sozinha em ${momentBr(last.at)}, no ${last.system}: ${what.join(", ") || "nada para conferir"}.`;
}

element("home-alone-on").addEventListener("change", async () => {
  const box = element<HTMLInputElement>("home-alone-on");
  const on = box.checked;
  box.disabled = true;
  const answer = await api.setBackground(on);
  box.disabled = false;
  if (!answer.ok) {
    box.checked = !on;
    element("home-said").textContent = "Não deu para guardar a sua escolha agora. Confira sua conexão e tente de novo.";
    return;
  }
  element("home-alone-last").textContent = on ? ALONE_ON : ALONE_OFF;
});

/**
 * One robot at a time in the lawyer's session (0317): while the background looks up alone, the panel starts nothing,
 * and says so; the lock is let go by itself when whoever holds it ends or dies.
 */
async function oneAtATime(work: () => Promise<void>): Promise<void> {
  let ran = false;
  await navigator.locks.request(WORK_LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    ran = true;
    await work();
  });
  if (!ran) {
    element("home-said").textContent =
      "O ONE está procurando uma ação sozinho no sistema do tribunal. Espere um minuto e toque de novo.";
  }
}

// ---------- Looking up filings that may be at the court (version 0.5, 0314) ----------

/** The lookups were started by themselves once in this panel: they never start again unasked. */
let lookedOnOpening = false;

const lookupName = (lookup: ExtensionLookup | ExtensionLookupOwed) =>
  [lookup.caseSeq ? `Caso ${lookup.caseSeq}` : "Ação", lookup.client].filter(Boolean).join(" · ");

/** The filings of each system ONE may look up there: one box per system, with its button. */
function showLookups(owed: readonly ExtensionLookupOwed[]) {
  const holder = element("home-lookups");
  holder.replaceChildren();
  const bySystem = new Map<string, ExtensionLookupOwed[]>();
  for (const item of owed) bySystem.set(item.system.key, [...(bySystem.get(item.system.key) ?? []), item]);
  for (const items of bySystem.values()) {
    const system = items[0]?.system;
    if (!system) continue;
    const box = document.createElement("div");
    box.className = "box attention";
    const title = document.createElement("h2");
    title.textContent = `Conferir no ${system.name}`;
    const text = document.createElement("p");
    text.textContent =
      `${plural(items.length, "ação pode ter chegado", "ações podem ter chegado")} ao tribunal sem o ONE ler a ` +
      `resposta. O ONE procura no ${system.name} e guarda o número e o recibo no caso.`;
    const names = document.createElement("p");
    names.className = "muted";
    names.textContent = items.map(lookupName).join(" · ");
    const row = document.createElement("div");
    row.className = "row";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "primary";
    button.textContent = "Procurar agora";
    button.addEventListener("click", () => void startLookups(system, items));
    row.append(button);
    box.append(title, text, names, row);
    holder.append(box);
  }
}

/**
 * The first time the panel opens on a court's tab with filings to look up there, ONE looks them up by itself: the
 * lawyer opened ONE's panel on the system, and nothing of a lookup sends anything to the court.
 */
async function lookUpOnOpening(owed: readonly ExtensionLookupOwed[]) {
  if (lookedOnOpening || owed.length === 0) return;
  lookedOnOpening = true;
  const host = hostOf(await activeTab());
  const here = owed.filter((item) => item.system.host === host);
  const system = here[0]?.system;
  if (system) await startLookups(system, here);
}

function showLookupsEnd(system: ExtensionSystem, end: LookupsRunEnd) {
  element("end-title").textContent =
    end.stopped === null ? `Procura no ${system.name} terminada` : `A procura no ${system.name} parou`;
  const lines = [
    end.found > 0
      ? `${plural(end.found, "ação encontrada", "ações encontradas")}: o número e o recibo estão no caso, em ONE.`
      : "",
    end.notFound > 0
      ? `${plural(end.notFound, "ação não apareceu", "ações não apareceram")} na consulta do ${system.name}. ` +
        "Confira no tribunal e diga em ONE, no caso, o que encontrou."
      : "",
    end.unclear > 0
      ? `${plural(end.unclear, "ação tem", "ações têm")} mais de um processo parecido no ${system.name}. ` +
        "Confira e anexe em ONE, no caso, o recibo do certo."
      : "",
    end.stopped === null ? "" : "A procura parou antes do fim. O ONE procura de novo mais tarde.",
  ].filter(Boolean);
  element("end-text").textContent = lines.join(" ") || "Nada para conferir agora.";
  element("end-look").hidden = true;
  show("end");
}

/** The stop buttons say what they stop: the batch, or the lookup. */
function stopWords(words: string) {
  element("run-stop").textContent = words;
  element("run-pause-stop").textContent = words;
}

function startLookups(system: ExtensionSystem, owed: readonly ExtensionLookupOwed[]) {
  return oneAtATime(() => lookUpNow(system, owed));
}

async function lookUpNow(system: ExtensionSystem, owed: readonly ExtensionLookupOwed[]) {
  const tab = await activeTab();
  if (!tab?.id || hostOf(tab) !== system.host) {
    element("home-said").textContent =
      `Abra o ${system.name} nesta janela, entre com o seu login e toque em Procurar agora.`;
    return;
  }
  stopping = false;
  element("run-title").textContent = `Procurando no ${system.name}`;
  element("run-now").textContent = "Começando.";
  element("run-log").replaceChildren();
  element("run-word").hidden = true;
  element("run-pause").hidden = true;
  element<HTMLButtonElement>("run-stop").disabled = false;
  stopWords("Parar a procura");
  show("run");

  const panel: LookupPanel = {
    tell(news) {
      if (news.kind === "looking") {
        element("run-now").textContent = `O ONE procura ${lookupName(news.lookup)} no ${system.name}.`;
      } else if (news.kind === "found") {
        const number = cnjOf(news.number);
        log(`${lookupName(news.lookup)}: encontrada${number ? `, processo ${number}` : ""}.`);
      } else if (news.kind === "not_found") {
        log(`${lookupName(news.lookup)}: não apareceu na consulta do tribunal.`);
      } else {
        log(`${lookupName(news.lookup)}: mais de um processo parecido.`);
      }
    },
    pause(pause) {
      element("run-pause-text").textContent = pauseText(pause.kind, pause.question, system);
      element("run-pause").hidden = false;
      return new Promise<"continue" | "stop">((resolve) => {
        pendingPause = (word) => {
          pendingPause = null;
          element("run-pause").hidden = true;
          resolve(word);
        };
        if (stopping) pendingPause("stop");
      });
    },
    stopped: () => stopping,
  };

  let end: LookupsRunEnd;
  try {
    end = await runLookups({
      api,
      driver: tabDriver(ext, tab.id, () => stopping),
      system,
      owed,
      panel,
      every: (ms, work) => {
        const timer = setInterval(work, ms);
        return () => clearInterval(timer);
      },
    });
  } catch {
    end = { found: 0, notFound: 0, unclear: 0, stopped: "unavailable" };
  }
  stopWords("Parar o lote");
  showLookupsEnd(system, end);
}

element("home-refresh").addEventListener("click", () => void loadHome());
element("home-unlink").addEventListener("click", async () => {
  if (!window.confirm("Desligar a extensão desta conta? Para desligar de vez, desligue também em ONE.")) return;
  await forget("Extensão desligada neste navegador.");
});

// ---------- Filing a batch ----------

let stopping = false;
let pendingWord: ((word: "go" | "stop") => void) | null = null;
let pendingPause: ((word: "continue" | "stop") => void) | null = null;

const log = (text: string) => {
  const item = document.createElement("li");
  item.textContent = text;
  element("run-log").append(item);
};

function pauseText(kind: string, question: string | null, system: ExtensionSystem): string {
  if (kind === "login")
    return `O ${system.name} pediu o login. Entre com o seu login na tela do tribunal e toque em Continuar.`;
  if (kind === "code") {
    return `O ${system.name} pediu o código de verificação. Digite o código na tela do tribunal e toque em Continuar.`;
  }
  if (kind === "court_error") {
    return `O tribunal não aceitou um dado${question ? `: ${question}` : ""}. Corrija na tela do tribunal e toque em Continuar.`;
  }
  if (kind === "question") {
    return `O ONE precisa de você${question ? `: ${question}` : ""}. Resolva na tela do tribunal e toque em Continuar.`;
  }
  return "O ONE não conseguiu seguir nesta tela. Faça este passo na tela do tribunal e toque em Continuar.";
}

const STOP_WORDS: Record<string, string> = {
  by_lawyer: "Você parou o lote. As ações que não foram enviadas voltaram para a fila em ONE.",
  not_confirmed: "Você parou o lote antes de enviar. As ações que não foram enviadas voltaram para a fila em ONE.",
  batch_not_running: "O lote foi parado em ONE.",
  not_found: "O lote foi parado em ONE.",
  not_working: "O lote foi parado em ONE.",
  package_outdated: "Um pacote mudou depois de aprovado. Aprove o lote de novo em ONE.",
  package_not_ready: "Um pacote deixou de estar pronto. Veja em ONE, em Protocolo.",
  already_filed: "Uma ação do lote já foi protocolada. Veja em ONE, em Protocolo.",
  not_signed: "Os arquivos de uma ação ainda não estão assinados. Veja em ONE, no caso.",
  not_a_signer: "Você não assina uma das ações do lote. Veja em ONE, em Protocolo.",
  too_many_screens: "O ONE leu telas demais nesta ação e parou. Fale com o suporte do ONE.",
  offline: "Não deu para falar com o ONE. Confira sua conexão; o que não foi enviado volta para a fila em ONE.",
  unavailable: "Não deu para falar com o ONE. Confira sua conexão; o que não foi enviado volta para a fila em ONE.",
};

function showEnd(system: ExtensionSystem, end: BatchRunEnd) {
  element("end-title").textContent =
    end.stopped === null ? `Lote protocolado no ${system.name}` : `O lote parou no ${system.name}`;
  const filed = end.filed > 0 ? `${plural(end.filed, "ação protocolada", "ações protocoladas")}. ` : "";
  element("end-text").textContent =
    end.stopped === null
      ? `${filed}O número e o recibo de cada uma estão no caso, em ONE.`
      : `${filed}${STOP_WORDS[end.stopped] ?? "O lote parou antes do fim. Veja em ONE, em Protocolo."}`;
  element("end-look").hidden = !end.lookFor;
  if (end.lookFor) {
    element("end-look-text").textContent =
      `Não deu para ler a resposta do tribunal depois do envio de ${caseName(end.lookFor)}. Confira no ${system.name} ` +
      "se ela foi distribuída e diga em ONE, no caso, o que encontrou. Nada dela é enviado de novo antes disso.";
  }
  show("end");
}

async function fetchFile(file: ExtensionFile) {
  try {
    const answer = await fetch(file.url);
    if (!answer.ok) return null;
    return { name: file.name, type: file.type, bytes: new Uint8Array(await answer.arrayBuffer()) };
  } catch {
    return null;
  }
}

function startBatch(batch: ExtensionBatch) {
  return oneAtATime(() => fileNow(batch));
}

async function fileNow(batch: ExtensionBatch) {
  const tab = await activeTab();
  if (!tab?.id || hostOf(tab) !== batch.system.host) {
    element("home-said").textContent =
      `Abra o ${batch.system.name} nesta janela, entre com o seu login e toque em Protocolar de novo.`;
    return;
  }
  const started = await api.start(batch.id);
  if (!started.ok) {
    await loadHome(
      started.error === "interrupted"
        ? "Este lote parou no meio de um protocolo. Pare o lote em ONE, em Protocolo, e aprove de novo."
        : started.error === "extension_outdated"
          ? "Esta extensão está desatualizada. Atualize como o quadro acima explica e toque em Atualizar."
          : started.error === "not_available"
            ? "Este lote já está sendo protocolado, ou acabou. Toque em Atualizar."
            : "Não deu para começar o lote agora. Toque em Atualizar e tente de novo.",
    );
    return;
  }

  stopping = false;
  element("run-title").textContent = `Protocolando no ${batch.system.name}`;
  element("run-now").textContent = "Começando.";
  element("run-log").replaceChildren();
  element("run-word").hidden = true;
  element("run-pause").hidden = true;
  element<HTMLButtonElement>("run-stop").disabled = false;
  show("run");

  const tabId = tab.id;
  const panel: RunPanel = {
    tell(news) {
      if (news.kind === "filing") {
        element("run-now").textContent = `O ONE está preenchendo ${caseName(news.filing)}.`;
      } else if (news.kind === "filed") {
        const number = cnjOf(news.number);
        log(`${caseName(news.filing)}: protocolada${number ? `, processo ${number}` : ""}.`);
      } else {
        element("run-now").textContent = `${caseName(news.filing)} espera a sua palavra.`;
      }
    },
    askWord(point) {
      element("run-word-text").textContent =
        `É um protocolo do ONE no ${batch.system.name} enquanto ele aprende o sistema. Confira a tela do tribunal ao ` +
        `lado: o ONE preencheu ${caseName(point.filing)} e parou antes de apertar ${point.botao || "o botão que envia"}.`;
      element("run-word").hidden = false;
      const word = new Promise<"go" | "stop">((resolve) => {
        pendingWord = resolve;
        if (stopping) resolve("stop");
      });
      return {
        word,
        close: () => {
          pendingWord = null;
          element("run-word").hidden = true;
        },
      };
    },
    pause(pause) {
      element("run-pause-text").textContent = pauseText(pause.kind, pause.question, batch.system);
      element("run-pause").hidden = false;
      return new Promise<"continue" | "stop">((resolve) => {
        pendingPause = (word) => {
          pendingPause = null;
          element("run-pause").hidden = true;
          resolve(word);
        };
        if (stopping) pendingPause("stop");
      });
    },
  };

  let end: BatchRunEnd;
  try {
    end = await runBatch({
      api,
      driver: tabDriver(ext, tabId, () => stopping),
      batchId: batch.id,
      system: batch.system,
      started: started.value,
      fetchFile,
      panel,
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      every: (ms, work) => {
        const timer = setInterval(work, ms);
        return () => clearInterval(timer);
      },
    });
  } catch {
    end = { filed: 0, unknown: 0, stopped: "unavailable", lookFor: null };
  }
  showEnd(batch.system, end);
}

element("run-word-go").addEventListener("click", () => pendingWord?.("go"));
element("run-word-stop").addEventListener("click", () => pendingWord?.("stop"));
element("run-pause-go").addEventListener("click", () => pendingPause?.("continue"));
element("run-pause-stop").addEventListener("click", () => pendingPause?.("stop"));
element("run-stop").addEventListener("click", () => {
  stopping = true;
  element<HTMLButtonElement>("run-stop").disabled = true;
  element("run-now").textContent = "Parando.";
  pendingWord?.("stop");
  pendingPause?.("stop");
});
element("end-back").addEventListener("click", () => void loadHome());

// ---------- The diagnosis of version 0.1: mapping a screen to a file ----------

type MapStatus = { ok: boolean; recording?: boolean; screens?: number; steps?: number; last?: string | null };
const ask = (message: Record<string, unknown>) => ext.runtime.sendMessage(message) as Promise<MapStatus>;

function showMap(status: MapStatus) {
  const screens = status.screens ?? 0;
  const steps = status.steps ?? 0;
  element("diag-counts").textContent =
    `${plural(screens, "tela mapeada", "telas mapeadas")} · ${plural(steps, "passo gravado", "passos gravados")}`;
  element("diag-record").textContent = status.recording ? "Parar de gravar" : "Gravar o caminho";
  element<HTMLButtonElement>("diag-download").disabled = screens === 0 && steps === 0;
  element<HTMLButtonElement>("diag-clear").disabled = screens === 0 && steps === 0;
}

async function diagnosisTab() {
  const tab = await activeTab();
  const system = courtSystemOf(hostOf(tab));
  element("diag-where").textContent =
    system && typeof tab?.id === "number"
      ? `${COURT_SYSTEMS[system].name}. Vá até a tela que quer mapear.`
      : `Abra ${courtSystemNames()} nesta janela e entre com o seu login.`;
  return system && typeof tab?.id === "number" ? tab.id : null;
}

element("diagnosis").addEventListener("toggle", async () => {
  if (!element<HTMLDetailsElement>("diagnosis").open) return;
  await diagnosisTab();
  showMap(await ask({ type: "status" }));
});

element("diag-map").addEventListener("click", async () => {
  const tabId = await diagnosisTab();
  if (tabId === null) return;
  const answer = await ask({ type: "capture", tabId });
  element("diag-said").textContent = answer.ok
    ? `Tela mapeada${answer.last ? `: ${answer.last}` : ""}.`
    : "Não encontrei uma tela do tribunal nesta aba. Recarregue a página e tente de novo.";
  showMap(await ask({ type: "status" }));
});

element("diag-record").addEventListener("click", async () => {
  const tabId = await diagnosisTab();
  const status = await ask({ type: "status" });
  const answer = await ask({ type: "record", tabId, on: !status.recording });
  element("diag-said").textContent = answer.recording
    ? "Gravando o caminho: cada clique e cada campo preenchido, sem o que foi digitado."
    : "Gravação parada.";
  showMap(await ask({ type: "status" }));
});

element("diag-download").addEventListener("click", async () => {
  const answer = (await ext.runtime.sendMessage({ type: "export" })) as { ok: boolean; file?: unknown };
  if (!answer.ok || !answer.file) return;
  const blob = new Blob([JSON.stringify(answer.file, null, 2)], { type: "application/json" });
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = `one-mapa-de-telas-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 10_000);
  element("diag-said").textContent = "Mapa baixado.";
});

element("diag-clear").addEventListener("click", async () => {
  if (!window.confirm("Apagar as telas mapeadas e o caminho gravado?")) return;
  await ask({ type: "clear" });
  element("diag-said").textContent = "Mapa apagado.";
  showMap(await ask({ type: "status" }));
});

// ---------- Opening ----------

async function open() {
  link = await loadLink();
  if (!link) {
    show("link");
    return;
  }
  await loadHome();
}

void open();
