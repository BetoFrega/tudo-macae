import { randomUUID } from "node:crypto";
import type { EditorialPersistence } from "@tudomacae/editorial-persistence";
import { createBlog, type BlogDependencies } from "@tudomacae/editorial-blog/blog";
import { createBlogStore } from "./db/editorialBlog";

/** The Blog panel over the editorial D1; distribution and purge confirmation arrive through `synchronize`. */
export function createEditorialBlog(dependencies: {
  persistence: EditorialPersistence;
  isOperator: BlogDependencies["isOperator"];
  synchronize: BlogDependencies["synchronize"];
  now?: () => number;
  newId?: () => string;
}) {
  const now = dependencies.now ?? Date.now;
  return createBlog({
    ...createBlogStore(dependencies.persistence, now),
    isOperator: dependencies.isOperator, now, newId: dependencies.newId ?? randomUUID, synchronize: dependencies.synchronize,
  });
}
