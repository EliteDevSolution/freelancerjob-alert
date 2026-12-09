const now = Date.now();

export const sampleProposal = `Olá! Vi que você precisa de um aplicativo para controlar a dispensa de casa e montar a lista de compras com alerta de validade.

Posso entregar Android e iOS em React Native, com cadastro de itens, quantidade, data de validade e estoque mínimo. A lista de compras sai desses limites, pronta para você ajustar antes do mercado.

Como eu começaria:
- Cadastro de itens com quantidade e validade
- Alertas quando a data ou o estoque chegar no limite
- Lista automática, separada do que já está em casa

Consigo te mostrar um fluxo navegável primeiro. Quer priorizar o alerta de validade ou a lista do supermercado?`;

export const sampleJob = {
  id: "demo",
  title: "Desenvolvimento de Aplicativo para Controle de Dispensa e Preços de Supermercado",
  description:
    "Busco um desenvolvedor para criar um aplicativo voltado para o gerenciamento inteligente da dispensa residencial e planejamento de compras de supermercado. O projeto deve contemplar as seguintes funcionalidades principais: 1. Controle de Dispensa: Cadastro de itens armazenados em casa com registro de quantidades, datas de validade e alertas automáticos quando os produtos estiverem próximos do fim ou de vencer. 2. Lista de Compras Inteligente: Geração automática de itens faltantes com base no estoque mínimo e na validade.",
  url: "https://www.freelancer.com/search/projects",
  type: "fixed",
  currency: "USD",
  budgetMin: 250,
  budgetMax: 500,
  skills: ["Android", "iOS", "React Native", "Flutter", "API", "Web Scraping", "Artificial Intelligence"],
  language: "pt",
  country: "Brazil",
  bids: 0,
  bidAvg: null,
  rating: null,
  submitted: now,
  updated: now,
  foundAt: now,
  status: "active",
  urgent: false,
  unread: true,
  saved: false,
  proposal: ""
};

export const sampleJobs = [
  sampleJob,
  {
    id: "demo-2",
    title: "React Native app for a grocery price tracker",
    description: "Build a small mobile app that compares supermarket prices and exports a shopping list.",
    url: "https://www.freelancer.com/search/projects",
    type: "fixed",
    currency: "USD",
    budgetMin: 80,
    budgetMax: 150,
    skills: ["React Native", "API", "JavaScript"],
    language: "en",
    country: "",
    bids: 4,
    bidAvg: 120,
    rating: null,
    submitted: now - 12 * 60 * 1000,
    updated: now - 12 * 60 * 1000,
    foundAt: now - 2 * 60 * 1000,
    status: "active",
    urgent: false,
    unread: false,
    saved: true,
    proposal: ""
  }
];
