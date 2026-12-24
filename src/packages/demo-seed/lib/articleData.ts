import articleData from "./data/articles.json";

interface DemoArticleBase {
  title: string;
  body: string;
  createdDaysAgo: number;
}

type DemoArticle = DemoArticleBase & (
  | { status: "draft" }
  | { status: "published"; publishedDaysAgo: number }
);

/** The Matérias of the demo mass, written as Blog posts through the API Worker. */
export const demoArticles: readonly DemoArticle[] = articleData as DemoArticle[];
