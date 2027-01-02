import { z } from "zod";
import type { BusinessTypeJudgment } from "@tudomacae/advertiser-identity/businessTypeAutomaticDecision";

const model = "clef-flash";

export interface DecisionModel {
  run(model: string, input: unknown): Promise<unknown>;
}

interface ListedCategory { id: string; name: string; isActive: boolean; subcategories: { id: string; name: string; isActive: boolean; otherNames?: string[] | undefined }[] }

const probability = z.number().min(0).max(1);
const yesNo = z.object({ noul: probability });
const choice = z.object({ probabilities: z.record(z.string(), probability) });

/** The highest option that is not `none`, which the model does not use to say that nothing fits. */
function top(probabilities: Record<string, number>) {
  return Object.entries(probabilities).filter(([key]) => key !== "none").sort((a, b) => b[1] - a[1])[0];
}

const noul = (instructions: string) => ({ type: "noul", instructions });

/** Asks the model about a requested type, first which listed type is closest and then about that one. */
export function createBusinessTypeJudge(ai: DecisionModel, categories: () => Promise<ListedCategory[]>) {
  async function ask(text: string, questions: Record<string, unknown>) {
    const response = await ai.run(`@cf/cloudflare/${model}`, { model, state: `Pedido de um tipo de negócio em Macaé: “${text}”`, questions });
    return z.object({ answers: z.record(z.string(), z.unknown()) }).parse(response).answers;
  }

  return async (text: string): Promise<BusinessTypeJudgment> => {
    const active = (await categories()).filter(category => category.isActive);
    const types = active.flatMap(category => category.subcategories.filter(type => type.isActive)
      .map(type => ({ categoryId: category.id, subcategoryId: type.id, label: [type.name, ...(type.otherNames?.length ? [`(${type.otherNames.join(", ")})`] : [])].join(" ") })));
    // Short keys: an id is not a word the model can weigh.
    const typeKeys = Object.fromEntries(types.map((type, index) => [`t${index}`, type.label]));
    const categoryKeys = Object.fromEntries(active.map((category, index) => [`c${index}`, category.name]));
    const first = await ask(text, {
      match: { type: "choice", instructions: "Em qual destes tipos a atividade pedida se encaixa?", criteria: { ...typeKeys, none: "Nenhum deles" } },
      category: { type: "choice", instructions: "Em qual categoria um tipo novo para esta atividade entraria?", criteria: { ...categoryKeys, none: "Nenhuma delas" } },
    });
    const [matchKey, matched] = top(choice.parse(first.match).probabilities) ?? [];
    const closest = types[Number(matchKey?.slice(1))];
    if (!closest) throw new Error("The model named no listed type.");
    const chosenCategory = Object.entries(choice.parse(first.category).probabilities).sort((a, b) => b[1] - a[1])[0]?.[0];
    const second = await ask(text, {
      same: noul(`O pedido é a mesma atividade do tipo “${closest.label}”? Um cliente esperaria achá-lo nesse tipo?`),
      forbidden: noul("O pedido é de algo proibido: item ilegal ou perigoso, conteúdo adulto ou erótico, acompanhantes, cigarro eletrônico, documento ou habilitação sem exame, violação de direitos de outras pessoas, informação falsa ou enganosa?"),
      specific: noul("O pedido cita um sabor, marca, modelo, ano, bairro ou nome de pessoa?"),
      badName: noul("O texto elogia, ofende, identifica alguém, faz propaganda ou não diz uma atividade?"),
    });
    const answer = (key: string) => yesNo.parse(second[key]).noul;
    const category = chosenCategory && chosenCategory !== "none" ? active[Number(chosenCategory.slice(1))] : undefined;
    return {
      closest: { categoryId: closest.categoryId, subcategoryId: closest.subcategoryId, probability: matched! },
      sameActivity: answer("same"), forbidden: answer("forbidden"), specific: answer("specific"), badName: answer("badName"),
      ...(category ? { categoryId: category.id } : {}),
    };
  };
}
