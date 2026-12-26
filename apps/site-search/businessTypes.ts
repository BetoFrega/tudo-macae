/** A type of Business the mural can offer; `name` is what the model reads. */
export interface BusinessTypeOption {
  id: string;
  name: string;
}

const decisionModel = "@cf/cloudflare/clef-flash";
const instructions = "O texto é o que uma pessoa de Macaé digitou na busca de negócios. Qual tipo de negócio resolve o que ela precisa?";
/** An answer for a need that no option solves, so that the model need not force a match. */
const noType = "none";
/** The model takes 255 options in one question, `noType` included. */
const maximumTypes = 254;
const maximumLength = 200;
/** Above one half, one type is likelier than all the others and `noType` together. */
const minimumProbability = 0.5;

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && value.length <= maximumLength;

export async function readBusinessTypeRequest(request: Request): Promise<{ need: string; types: BusinessTypeOption[] } | undefined> {
  try {
    const { need, types } = await request.json() as { need?: unknown; types?: unknown };
    if (!isText(need) || !Array.isArray(types) || !types.length || types.length > maximumTypes) return undefined;
    const options = types as Array<Partial<Record<keyof BusinessTypeOption, unknown>> | null>;
    if (!options.every(option => isText(option?.id) && isText(option.name))) return undefined;
    return { need: need.trim(), types: types as BusinessTypeOption[] };
  }
  catch { return undefined; }
}

/**
 * The type whose Businesses solve what the visitor typed, or none. Similarity between texts
 * cannot tell this: "faxineira" and "buquê" resemble "Papelaria e escritório" as much as
 * "dor de dente" resembles "Clínicas odontológicas".
 */
export async function chooseBusinessType(ai: Pick<Ai, "run">, need: string, types: BusinessTypeOption[]): Promise<string | undefined> {
  const criteria = { ...Object.fromEntries(types.map((type, index) => [`t${index}`, type.name])), [noType]: "Nenhum destes tipos atende" };
  const { answers } = await ai.run(decisionModel, {
    model: "clef-flash", state: need, questions: { type: { type: "choice", instructions, criteria } },
  }) as { answers: { type: { probabilities: Record<string, number> } } };
  return types.find((_type, index) => (answers.type.probabilities[`t${index}`] ?? 0) > minimumProbability)?.id;
}
