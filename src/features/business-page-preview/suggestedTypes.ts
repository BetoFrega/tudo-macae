import type { ActivityAreaCategory } from "@tudomacae/advertiser-identity/ui";
import { normalizedWords } from "@tudomacae/text-normalization/normalizedWords";
import { slugify } from "@tudomacae/text-normalization/slugify";

/**
 * What a person who sells or does each type writes, by subcategory slug. A renamed or new
 * subcategory is never suggested until it is listed here. A word that fits several trades,
 * such as "venda" or "aula", stays out: a wrong suggestion costs more than none.
 */
const words: Record<string, string> = {
  "lanches": "lanche, lanchonete, hamburguer, pizza, pizzaria, pastel, pasteis, acai, cachorro quente, sanduiche, salgado, tapioca, espetinho",
  "refeicoes": "refeicao, refeicoes, marmita, marmitex, quentinha, almoco, jantar, restaurante, self service, comida caseira, buffet",
  "doces": "doce, bolo, torta, brigadeiro, confeitaria, confeiteira, sobremesa, sorvete, chocolate, trufa, cupcake, docinho",
  "padarias": "padaria, pao, paes, padeiro",
  "aluguel": "casa para alugar, apartamento para alugar, aluguel de casa, aluguel de apartamento, aluguel de imovel, aluguel de imoveis, kitnet, quitinete",
  "venda": "venda de imovel, venda de imoveis, casa a venda, apartamento a venda, venda de terreno, terreno a venda, corretor de imoveis, corretora de imoveis",
  "temporada": "aluguel por temporada, aluguel de temporada, casa de temporada, casa de praia",
  "comercial": "sala comercial, ponto comercial, loja para alugar, galpao",
  "carros": "venda de carro, revenda de carro, seminovo, carro usado",
  "motos": "moto, motocicleta",
  "caminhoes": "caminhao, caminhoes, carreta",
  "pecas": "autopeca, peca de carro, peca de moto, pneu",
  "locacao-de-veiculos": "aluguel de carro, alugo carro, locadora, locacao de veiculo",
  "postos-de-combustiveis": "posto de gasolina, posto de combustivel, gasolina, etanol",
  "psicologia": "psicologo, psicologa, psicologia, terapia, terapeuta",
  "domesticos": "faxina, faxineira, diarista, encanador, eletricista, chaveiro, jardineiro, sou baba, trabalho de baba, passadeira, costureira, limpeza de casa",
  "manutencao": "conserto, consertamos, manutencao, oficina, mecanico, encanador, eletricista, lava jato, borracharia, borracheiro, ar condicionado, refrigeracao",
  "beleza": "manicure, pedicure, cabelo, cabeleireiro, cabeleireira, barbearia, barbeiro, maquiagem, sobrancelha, depilacao, unha, salao de beleza, estetica",
  "transporte": "frete, mudanca, motorista, transporte, carreto, guincho, taxi, motoboy, van escolar",
  "advocacia": "advogado, advogada, advocacia",
  "apoio-administrativo": "digitacao, despachante, secretaria virtual",
  "contabilidade": "contador, contadora, contabilidade, imposto de renda",
  "consultoria-empresarial": "consultoria",
  "seguros": "seguro de vida, seguro de carro, seguro auto, corretor de seguro, corretora de seguro",
  "hospedagem": "pousada, hotel, hostel, hospedagem",
  "academias": "academia, musculacao, natacao, crossfit, pilates, personal trainer",
  "midia": "fotografo, fotografa, fotografia, filmagem, social media, grafica, publicidade, marketing",
  "eletronicos": "conserto de celular, capinha, computador, notebook, eletronico, informatica, videogame",
  "moveis": "moveis, marcenaria, marceneiro, sofa, colchao, colchoes",
  "roupas": "venda de roupa, vendo roupa, loja de roupa, brecho",
  "idiomas": "ingles, espanhol, idioma",
  "ensino-tecnico": "curso tecnico",
  "educacao-basica": "escola infantil, escola particular, creche, reforco escolar",
  "cursos-profissionalizantes": "curso profissionalizante, curso de, aula de violao, aula de musica",
  "ensino-superior": "faculdade, pos graduacao",
  "clinicas-medicas": "medico, medica, clinica medica, fisioterapia, fisioterapeuta, nutricionista, pediatra",
  "planos-de-saude": "plano de saude",
  "clinicas-odontologicas": "dentista, odontologia, odontologico",
  "laboratorios": "laboratorio, exame de sangue",
  "hospitais": "hospital",
  "farmacias": "farmacia, drogaria",
  "engenharia-e-construcao": "pedreiro, reforma, engenheiro, engenheira, arquiteto, arquiteta, pintor, construtora, gesseiro",
  "materiais-de-construcao": "material de construcao, materiais de construcao, cimento, tijolo",
  "equipamentos-industriais": "equipamento industrial, equipamentos industriais",
  "servicos-industriais": "servico industrial, servicos industriais, caldeiraria, usinagem, solda industrial",
  "supermercados-e-atacadistas": "mercado, mercadinho, supermercado, atacado, mercearia, hortifruti",
  "moda-e-vestuario": "venda de roupa, vendo roupa, loja de roupa, vestido, sapato, calcado, lingerie, moda, biquini",
  "papelaria-e-escritorio": "papelaria, material escolar",
  "joias-e-acessorios": "joia, semijoia, bijuteria, relogio, oculos, acessorio",
  "livrarias": "livro, livraria",
  "shopping-centers": "shopping",
  "pet-shops": "pet shop, petshop, banho e tosa, racao",
  "cosmeticos-e-perfumaria": "cosmetico, perfume, perfumaria, revendo natura, revendo boticario",
  "eletrica": "eletricista, instalacao eletrica",
  "hidraulica": "bombeiro hidraulico, encanador, encanamento, vazamento, desentupidor",
  "trilhas-e-cachoeiras": "trilha, cachoeira",
  "passeios-de-barco": "passeio de barco, lancha, escuna",
  "guias-e-agencias": "guia de turismo, agencia de viagem, agencia de turismo",
  "esportes-de-aventura": "rapel, tirolesa, mergulho, rafting",
  "flores-e-jardinagem": "flor, flores, floricultura, buque, jardinagem, venda de planta, planta ornamental",
};

const mostSuggestions = 3;

/** Every word that leads to a type: the listed ones and the ones administrators added. */
export function typeWords(subcategory: { name: string; otherNames?: string[] }): string[] {
  return [...words[slugify(subcategory.name)]?.split(", ") ?? [], ...subcategory.otherNames ?? []];
}

/** Singular and plural match each other. */
const comparable = (text: string) => ` ${normalizedWords(text).map(word => word.replace(/(?<=[rz])es$|s$/u, "")).join(" ")} `;

/**
 * The types found in what the person wrote about what they sell, as `category:subcategory`, best first.
 * It runs in the browser: the text must not leave the device before the person asks to publish.
 */
export function suggestedTypes(text: string, categories: ActivityAreaCategory[]): string[] {
  const written = comparable(text);
  return categories.filter(category => category.isActive)
    .flatMap(category => category.subcategories.filter(subcategory => subcategory.isActive).map((subcategory) => {
      const found = new Set(typeWords(subcategory).map(comparable).filter(word => written.includes(word)));
      return { area: `${category.id}:${subcategory.id}`, matches: found.size };
    }))
    .filter(type => type.matches > 0)
    .sort((a, b) => b.matches - a.matches)
    .slice(0, mostSuggestions)
    .map(type => type.area);
}
