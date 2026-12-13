import { read, receive, type TestMailboxEnv } from "./adapters/mailbox";

export default {
  email: (message, env) => receive(message, env),
  fetch: (request, env) => read(request, env),
} satisfies ExportedHandler<TestMailboxEnv>;
