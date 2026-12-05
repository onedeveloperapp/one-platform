/**
 * What the header bell says.
 *
 * A notification is stored as text (`notifications.title` / `body`), so the
 * language is chosen when it is written: `notifyLocalized`
 * (lib/notifications.ts) picks the copy here for each recipient. ONE writes in
 * Portuguese only; `BellCopy` is the type a second language would have to
 * match.
 *
 * The rules are the e-mails' (packages/email/src/copy/pt-BR.ts): a plan called
 * by the name it has in the data and never by a word written here, no sentence
 * that depends on the gender of that name, and dates that arrive already
 * formatted for the reader.
 */

export type BellLocale = "pt-BR";

const BELL_LOCALES: readonly BellLocale[] = ["pt-BR"];

/** The language a profile carries when the bell is written in it, else Portuguese. */
export const toBellLocale = (value: string | null | undefined): BellLocale =>
  BELL_LOCALES.find((locale) => locale === value) ?? "pt-BR";

export type BellText = { title: string; body: string };

const ptBR = {
  /** A new account is confirmed. */
  welcome: (): BellText => ({
    title: "Sua conta está criada",
    body: "A sua conta no ONE está pronta para uso.",
  }),

  /** A subscription went live. */
  planActive: (plan: string): BellText => ({
    title: "Pagamento confirmado",
    body: `${plan} já vale na sua conta.`,
  }),

  /** A one-time access was granted. `until` is the end of its term, already formatted; null when it has none. */
  accessGranted: (plan: string, until: string | null): BellText => ({
    title: "Acesso liberado",
    body: until
      ? `Pagamento confirmado: ${plan}. O acesso está liberado na sua conta até ${until}.`
      : `Pagamento confirmado: ${plan}. O acesso está liberado na sua conta.`,
  }),

  /** The term of a one-time access ran out and nothing else keeps the account active. */
  accessEnded: (plan: string, date: string): BellText => ({
    title: "Seu acesso terminou",
    body: `${plan} terminou em ${date}. Para renovar, faça uma nova compra em Cobrança.`,
  }),

  /** A late payment went through. */
  paymentRecovered: (): BellText => ({
    title: "Pagamento confirmado",
    body: "Sua assinatura está em dia e seu acesso segue liberado.",
  }),

  /** A charge failed. `days` is the grace period, 0 when there is none. */
  paymentFailed: (days: number): BellText => ({
    title: "Não conseguimos processar seu pagamento",
    body:
      days > 0
        ? `Atualize sua forma de pagamento em até ${days === 1 ? "1 dia" : `${days} dias`} para não interromper seu acesso.`
        : "Atualize sua forma de pagamento para manter seu acesso.",
  }),

  /** A subscription ended. `keepsAccess` is true when another purchase still keeps the account active. */
  subscriptionEnded: (plan: string, keepsAccess: boolean): BellText => ({
    title: "Sua assinatura foi encerrada",
    body: keepsAccess ? `${plan} terminou. O acesso continua por outra compra ativa.` : `${plan} terminou.`,
  }),

  /** A paid period that does not renew is about to end. */
  termEnding: (plan: string, date: string): BellText => ({
    title: "O período pago está terminando",
    body: `O período pago de ${plan} vai até ${date}. Para continuar depois dessa data, faça uma nova compra em Cobrança.`,
  }),

  /** Somebody took the firm's whole portfolio (migration 0117): told to the others who decide or manage it. */
  portfolioTaken: (person: string): BellText => ({
    title: "A carteira do escritório foi levada",
    body: `${person} gerou o arquivo com a carteira inteira, com os dados pessoais de todos os clientes. Se você não esperava por isso, fale com essa pessoa.`,
  }),

  /** Somebody cleared the firm's cases and clients (migration 0161): told to the others who decide or manage it. */
  firmDataCleared: (person: string): BellText => ({
    title: "Os casos e clientes do escritório foram apagados",
    body: `${person} apagou os casos, os clientes e as conversas do escritório para começar de novo. Se você não esperava por isso, fale com essa pessoa.`,
  }),

  /** A travel agency accepted the firm's invitation (migration 0069): told to who manages the firm. */
  partnerJoined: (partner: string): BellText => ({
    title: "Agência parceira conectada",
    body: `${partner} aceitou o convite e já pode cadastrar os passageiros da parceria.`,
  }),

  /** The agency ended its partnership with the firm: told to who manages the firm. */
  partnerEndedByPartner: (partner: string): BellText => ({
    title: "Parceria encerrada pela agência",
    body: `${partner} encerrou a parceria. Os casos que já existem continuam no escritório.`,
  }),

  /** The firm ended its partnership with the agency: told to who manages the agency. */
  partnerEndedByFirm: (firm: string): BellText => ({
    title: "Parceria encerrada pelo escritório",
    body: `${firm} encerrou a parceria. A agência não cadastra mais passageiros para o escritório, e o que não virou caso é apagado no prazo de guarda.`,
  }),

  /**
   * A passenger of the agency flies soon with no agreement (migration 0094): told once per trip to who manages the
   * agency and who registered the passenger. `when` is the departure as the agency registered it.
   */
  paxUnagreedDeparture: (name: string, when: string): BellText => ({
    title: "Passageiro voa sem acordo",
    body: `${name} voa em ${when} e ainda não concordou no link. O ONE só acompanha o voo de quem concordou: envie o link antes da viagem.`,
  }),

  /**
   * ONE triaged a publication by itself (migration 0104): the lawyer it was addressed to (or, with none of the firm,
   * who triages) is asked to say they are aware of it. `what` is what ONE said it is, in words ("uma audiência"),
   * and `where` the case it is of ("do caso nº 12"), or empty.
   */
  publicationTriaged: (what: string, where: string): BellText => ({
    title: "O ONE triou uma publicação",
    body: `O ONE triou como ${what} uma publicação${where ? ` ${where}` : ""}. Confira e confirme que está ciente. O ONE pode errar.`,
  }),

  /** The awareness of a triage ONE made still waits past the setting's hours: said again once a day. */
  publicationAckLate: (what: string, where: string, hours: number): BellText => ({
    title: "Falta a sua ciência de uma publicação",
    body: `O ONE triou como ${what} uma publicação${where ? ` ${where}` : ""} há mais de ${hours} horas, e ninguém confirmou que está ciente.`,
  }),

  /**
   * A package ready to file that nobody filed for days (migration 0269), to a lawyer of its lawsuit. `what` names the
   * lawsuit ("A ação do caso 12"), `system` the court's system, and `since` the day it became ready, already formatted.
   */
  filingWaits: (what: string, system: string, since: string): BellText => ({
    title: "Ação pronta para protocolar",
    body: `${what} espera o protocolo no ${system} desde ${since}. O pacote, a ficha com cada dado e os passos estão no caso.`,
  }),

  /**
   * ONE's browser signs in at a court for a batch the lawyer approved and the court asked the code of their app or
   * their e-mail (migration 0284). `minutes` is how long ONE waits for it.
   */
  filingBatchCode: (system: string, byEmail: boolean, minutes: number): BellText => ({
    title: "O tribunal pediu o seu código",
    body: `O ONE está entrando no ${system} para protocolar o seu lote, e o tribunal ${
      byEmail ? "mandou um código ao seu e-mail" : "pediu o código do seu aplicativo"
    }. Digite o código em Protocolo nos próximos ${minutes} minutos.`,
  }),

  /** ONE's browser holds the first filing at a system it still learns, before anything that may send it (0284). */
  filingBatchConfirm: (system: string): BellText => ({
    title: "O ONE espera a sua confirmação",
    body: `O ONE preencheu a primeira ação no ${system} e parou antes de enviar. Confira a tela do tribunal em Protocolo e confirme para protocolar.`,
  }),

  /** ONE's browser stopped a batch for a reason not a person's own (0284). */
  /**
   * A lawsuit of the lawyer waits at a court's screen where they never said how ONE files for them (migration 0304):
   * the case opens on the choice. `what` names the lawsuit ("A ação do caso nº 19"), `system` the court's system.
   */
  filingAccessAsk: (what: string, system: string): BellText => ({
    title: "O ONE precisa do seu acesso ao tribunal",
    body: `${what} está pronta para o ${system}, onde você ainda não escolheu como o ONE protocola por você. Escolha no próprio caso, e o ONE protocola assim que você aprovar o lote.`,
  }),

  filingLookupAsk: (what: string, system: string, step: string): BellText => ({
    title: "O ONE precisa conferir uma ação no tribunal",
    body: `${what} pode ter chegado ao ${system} sem o ONE ler a resposta. ${step} Nada dela é enviado de novo antes disso.`,
  }),

  /**
   * A bill's reminders ended with nothing paid (0321): seven days after its day, to who decides for the firm. `who` is
   * the client's name, `amount` what is left of it and `day` its due day, both already formatted.
   */
  billRemindersEnded: (who: string, amount: string, day: string): BellText => ({
    title: "Os lembretes de uma conta terminaram",
    body: `${who ? `A conta de ${who}` : "Uma conta"}, de ${amount}, venceu em ${day} e o extrato não trouxe o pagamento. O ONE não escreve mais ao cliente: decida o que fazer em Contas.`,
  }),

  /** A colleague named a person in a comment of a task (0320). `who` is the colleague's name, `task` the task's. */
  taskMention: (who: string, task: string): BellText => ({
    title: "Citaram você numa tarefa",
    body: `${who} comentou a tarefa "${task}" e citou você.`,
  }),

  filingBatchStopped: (system: string): BellText => ({
    title: "O protocolo do lote parou",
    body: `O ONE parou o lote do ${system}. Em Protocolo, veja o motivo e o que fazer; o que não foi enviado volta para a fila de prontos.`,
  }),

  /**
   * A colleague passed a conversation to the reader (migration 0327). `who` passed it, `contact` is who wrote to the
   * firm, and `note` the colleague's words for the reader, or null.
   */
  conversationPassed: (who: string, contact: string, note: string | null): BellText => ({
    title: "Uma conversa passou para você",
    body: note
      ? `${who} passou para você a conversa com ${contact}: "${note}"`
      : `${who} passou para você a conversa com ${contact}. Ela fica com você até alguém devolver ao ONE.`,
  }),

  /**
   * ONE booked a meeting of the reader's with a client, at a time the client chose of the reader's free ones (0350).
   * `when` is already in words; `pausedSeq`, the case paused until then.
   */
  meetingBooked: (contact: string, when: string, pausedSeq: number | null, by: string | null = null): BellText => ({
    title: "Uma reunião com você foi marcada",
    body: `${by ? `${by} marcou a sua conversa com ${contact}` : `${contact} marcou uma conversa com você`}, ${when}.${
      pausedSeq ? ` O caso nº ${pausedSeq} fica pausado até você dizer como ele segue.` : ""
    }`,
  }),

  /** The client called off their meeting with the reader (0350). `when` is already in words. */
  meetingCancelled: (contact: string, when: string): BellText => ({
    title: "Uma reunião com você foi desmarcada",
    body: `${contact} desmarcou a conversa de ${when}. O horário volta a ficar livre na sua agenda.`,
  }),

  /** A colleague mentioned the reader in an internal note of a conversation (0327). */
  conversationMention: (who: string, contact: string): BellText => ({
    title: "Citaram você numa conversa",
    body: `${who} citou você numa nota interna da conversa com ${contact}. Só o time vê a nota.`,
  }),

  /** A colleague mentioned the reader in a room of the team (0329). `room` is the room's name. */
  roomMention: (who: string, room: string): BellText => ({
    title: "Citaram você numa sala do time",
    body: `${who} citou você na sala ${room}.`,
  }),

  /**
   * ONE called a person of the firm to a conversation it could not go on with alone (0048), told to who attends.
   * `reason` is ONE's own sentence.
   */
  personCalled: (contact: string, reason: string): BellText => ({
    title: "O ONE chamou uma pessoa",
    body: `A conversa com ${contact} espera alguém do escritório. ${reason}`,
  }),

  /** A client wrote in a conversation the reader holds: the browser's notice only, never the bell. */
  conversationMessage: (contact: string, text: string | null): BellText => ({
    title: contact,
    // A notice carries the start of the message: a push service takes a few kilobytes at most.
    body: text ? (text.length > 140 ? `${text.slice(0, 139).trimEnd()}…` : text) : "Mandou um arquivo.",
  }),

  /**
   * The attendance screen open in the reader's browser saw a conversation become theirs (passed to them, 0327), with
   * no word of who passed it: the browser's notice only, under the same tag as the server's, which says who.
   */
  conversationYours: (contact: string): BellText => ({
    title: "Uma conversa passou para você",
    body: `A conversa com ${contact} fica com você até alguém devolver ao ONE.`,
  }),

  /** A colleague wrote in a room of the team the reader is in (0329): the browser's notice of the open screen only. */
  roomMessage: (room: string): BellText => ({
    title: "Mensagem nova numa sala do time",
    body: `Alguém do time escreveu na sala ${room}.`,
  }),

  /**
   * A message the reader left to go later could not go (0328). `contact` is who it was for; the reason is the
   * database's code.
   */
  scheduledNotSent: (contact: string, reason: "window_closed" | "number_disconnected" | "opted_out"): BellText => ({
    title: "Uma mensagem agendada não saiu",
    body: `A mensagem que você deixou para ${contact} não saiu: ${
      reason === "window_closed"
        ? "as 24 horas depois da última mensagem da pessoa acabaram antes do horário. Envie um modelo aprovado para retomar a conversa."
        : reason === "number_disconnected"
          ? "o WhatsApp do escritório estava desconectado no horário."
          : "a pessoa pediu para não receber mais mensagens."
    }`,
  }),

  /**
   * The platform's operators only (migration 0255): a provider of the AI refuses the platform's account (its key, its
   * credit). `since` is already formatted for the reader.
   */
  aiDown: (provider: string, since: string): BellText => ({
    title: "A IA do ONE parou",
    body: `Desde ${since}, a ${provider} recusa a conta da plataforma. O que depende dela está pausado nos escritórios, sem gastar tentativas, e volta sozinho quando a chave ou o crédito forem acertados.`,
  }),

  /** The platform's operators only (0255): the provider answers again. */
  aiUp: (provider: string, since: string): BellText => ({
    title: "A IA do ONE voltou",
    body: `Desde ${since}, a ${provider} voltou a responder. O que esperava por ela continua sozinho.`,
  }),

  /** Support opened the account. `operator` is the name of who did, when known. */
  supportAccess: (operator: string | null, reason: string, minutes: number): BellText => ({
    title: "Acesso de suporte à sua conta",
    body: `${operator ?? "A equipe de suporte"} acessou sua conta para investigar: "${reason}". O acesso é somente leitura e expira em ${minutes} minutos.`,
  }),
};

export type BellCopy = typeof ptBR;

const COPY: Record<BellLocale, BellCopy> = { "pt-BR": ptBR };

/** The bell's copy in one language. */
export const bellCopyFor = (locale: BellLocale): BellCopy => COPY[locale];
