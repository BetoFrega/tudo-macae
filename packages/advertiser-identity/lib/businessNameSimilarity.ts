import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";

const connectors = new Set(["a", "as", "com", "da", "das", "de", "do", "dos", "e", "em", "na", "nas", "no", "nos", "o", "os", "s"]);

/** Folded words that say what a Business is or where it stands, not which one it is. */
const commonWords = new Set([
  "academia", "acai", "advocacia", "advogado", "advogados", "assessoria", "atelie", "auto", "autoescola", "autopeca", "bar",
  "barbearia", "beleza", "bistro", "boteco", "burger", "burguer", "cafe", "cafeteria", "churrascaria", "clinica", "colegio",
  "comercio", "confeitaria", "construcao", "construtora", "consultoria", "consultorio", "contabil", "contabilidade",
  "conveniencia", "corretora", "creche", "distribuidora", "doceria", "drogaria", "educacional", "eletrica", "empresa",
  "engenharia", "escola", "esmalteria", "espaco", "estudio", "farmacia", "floricultura", "forneria", "gastronomia",
  "gelateria", "gourmet", "grill", "hamburguer", "hamburgueria", "hidraulica", "hortifruti", "hospital", "hotel", "idiomas",
  "imobiliaria", "imoveis", "informatica", "instituto", "joalheria", "joias", "laboratorio", "lanche", "lanchonete",
  "lavanderia", "livraria", "loja", "marmitaria", "materiais", "mecanica", "mercadinho", "mercado", "moda", "moveis",
  "negocios", "odontologia", "odontologica", "odontologico", "oficina", "otica", "padaria", "panificadora", "papelaria",
  "pastelaria", "peca", "perfumaria", "perfume", "pet", "petisco", "petshop", "pizza", "pizzaria", "pizzeria", "pousada",
  "quiosque", "restaurante", "salao", "seguros", "servico", "shop", "sorveteria", "studio", "supermercado", "sushi", "tintas",
  "transportes", "turismo", "veiculos",
  // Place and legal form.
  "centro", "ltda", "macae", "me", "plaza", "rj", "shopping",
].map(foldedWord));

/** Sibling spellings share a fold: "Villa" and "Vila", "Lanche" and "Lanches". */
function foldedWord(word: string) {
  const single = word.replace(/(\D)\1+/gu, "$1");
  return single.length > 3 ? single.replace(/s$/u, "") : single;
}

function nameWords(name: string) {
  const named = normalizedWords(name);
  const meaningful = named.filter(word => !connectors.has(word));
  // A name made only of connectors, such as "A&O", is told apart by them.
  const words = [...new Set((meaningful.length ? meaningful : named).map(foldedWord))];
  const distinctive = words.filter(word => !commonWords.has(word));
  return { words, distinctive: distinctive.length ? distinctive : words };
}

/** The highest similarity: every word shared, in the variants and in the whole name. */
const sameName = 11.1;

const letterCount = (words: string[]) => words.join("").length;

/** Share of letters in words both sides have, from 0 to 1. Words split differently are the same: "Jiu-Jitsu" and "Jiujitsu". */
function sharedLetters(left: string[], right: string[]) {
  const total = letterCount(left) + letterCount(right);
  if (total && left.join("") === right.join("")) return 1;
  return total ? 2 * letterCount(left.filter(word => right.includes(word))) / total : 0;
}

/** A name, and the part before a dash that separates a branch or an explanation: "Subway - Shopping Plaza". */
function nameVariants(name: string) {
  const [head = ""] = name.split(/\s[-–—]\s/u);
  return head === name ? [name] : [name, head];
}

/** At 0.65, "Doce Alma" reaches "Doce Alma Confeitaria Saudável", and "Casa Verde" stays apart from "Casa Azul". */
const similarEnough = 0.65;

/**
 * A name inside the other also counts when it opens the other, "Unimed" and "Unimed Costa do Sol", or leaves one word
 * out, which may be a trade the list lacks: "Farol" and "Estética Farol". "Sol" alone does not reach "Unimed Costa do Sol".
 */
function suggestSameBusiness(left: string[], right: string[]) {
  if (sharedLetters(left, right) >= similarEnough) return true;
  const [shorter, longer] = left.length < right.length ? [left, right] : [right, left];
  return shorter.length > 0 && shorter.every(word => longer.includes(word))
    && (longer.length - shorter.length === 1 || shorter.includes(longer[0]!));
}

/** How alike two Business names are, or null when they do not suggest the same Business. Higher sorts first. */
export function businessNameSimilarity(typed: string, existing: string): number | null {
  // Comparing words misses names without any, and ties with other spellings of the same name.
  if (typed.trim().toLowerCase() === existing.trim().toLowerCase()) return sameName;
  const scores = nameVariants(typed).flatMap(left => nameVariants(existing).map((right) => {
    const [from, to] = [nameWords(left), nameWords(right)];
    // The distinctive words decide; the trade words only order equal candidates.
    return { alike: suggestSameBusiness(from.distinctive, to.distinctive), distinctive: sharedLetters(from.distinctive, to.distinctive), all: sharedLetters(from.words, to.words) };
  }));
  const similar = scores.filter(score => score.alike);
  if (!similar.length) return null;
  // Branches of one brand tie on the part before the dash; the whole name puts the typed branch first.
  const wholeName = sharedLetters(nameWords(typed).words, nameWords(existing).words);
  return Math.max(...similar.map(score => score.distinctive * 10 + score.all)) + wholeName / 10;
}
