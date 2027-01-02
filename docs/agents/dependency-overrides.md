# Dependency override maintenance

The [0006 policy](../adr/0006-npm-overrides-for-transitive-advisories.md) owns the
architectural choice. This guide owns the operational removal conditions transferred
on 2026-10-04; `pnpm-workspace.yaml` owns installed override values. Recheck the dated
advisory rationale before relying on it as current upstream state.

## Override entries and exit conditions

Verifique os overrides declarados e os ranges originais de todas as cópias no
lockfile. O lockfile do pnpm guarda só a versão resolvida; o comando consulta no
registro o range que cada cópia do pai pede:

```sh
node <<'NODE'
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { parse, parseAllDocuments } = require('yaml');
const { overrides } = parse(readFileSync('pnpm-workspace.yaml', 'utf8'));
const { packages } = parseAllDocuments(readFileSync('pnpm-lock.yaml', 'utf8'))
  .map(document => document.toJS()).at(-1);
console.log({ overrides });
for (const [selector, version] of Object.entries(overrides)) {
  const [parent, child] = selector.split('>');
  const copies = Object.keys(packages).filter(id => id.slice(0, id.lastIndexOf('@')) === parent);
  if (!copies.length) console.log({ parent, state: 'absent from lockfile' });
  for (const copy of copies) console.log({ copy, child, override: version,
    requested: execFileSync('pnpm', ['view', copy, `dependencies.${child}`], { encoding: 'utf8' }).trim() || null });
}
NODE
```

A tabela conserva o racional de adoção, incluindo as versões antigas; a presença do
override não prova que ele continue necessário. Quando o comando informar um pai ausente
do lockfile, ou um `requested` que já alcança a correção em todas as cópias do pai,
remova o override e a linha dele.

| Override                          | Alerta              | Racional de adoção                                             | Remover quando                                                                                       |
| --------------------------------- | ------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `typed-rest-client` → `qs@6.16.2` | GHSA-q8mj-m7cp-5q26, GHSA-x5fp-wj9c-mxmx, GHSA-4mjr-xmp4-gh2g, CVE-2026-110816 | `typed-rest-client@2.3.1` pina `qs@6.15.1` | `typed-rest-client` aceitar `qs@>=6.16.1` e resolver uma versão sem advisories após remover o override |
| `@typescript-eslint/typescript-estree`, `@stryker-mutator/core` → `minimatch@11.0.25` | GHSA-g3hv-75wg-m249, GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4, GHSA-hqmv-qgp3-jx75, GHSA-3924-r96c-gp9w, GHSA-p9q2-3w37-w9wr | Em 2026-12-23, `@typescript-eslint/typescript-estree@8.67.0` pede `^10.2.2` e `@stryker-mutator/core@10.1.1` `~10.2.4`; a correção completa só existe na 11.0.25 (GHSA-p9q2-3w37-w9wr, conferido em 2026-12-30) | Todas as cópias dos dois pais aceitarem `minimatch@>=11.0.25` e resolverem uma versão sem advisories após remover os overrides |
| `satori` → `fflate@0.7.5` | GHSA-px8p-9vwx-vf98 | `satori@0.33.5` pina `fflate@0.7.3` | `satori` aceitar `fflate@>=0.7.5` e resolver uma versão sem advisories após remover o override |
| `@tailwindcss/typography` → `postcss-selector-parser@7.1.8` | GHSA-rj75-hqrm-r3gf, GHSA-67xj-gfww-g738 | `@tailwindcss/typography@0.5.20` pina `postcss-selector-parser@6.0.10` | `@tailwindcss/typography` aceitar `postcss-selector-parser@>=7.1.8` e resolver uma versão sem advisories após remover o override |
| `micromark-extension-math` → `katex@0.19.0` | GHSA-238p-pmpm-9mq7 | `micromark-extension-math@3.1.0` pede `katex@^0.16.0` | `micromark-extension-math` aceitar `katex@>=0.18.2` e resolver uma versão sem advisories após remover o override |
| `miniflare`, `@cloudflare/vite-plugin` → `ws@8.23.4` | GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr, GHSA-8862-65x6-997w, GHSA-25qv-j4h4-x525 | Em 2027-01-02, `miniflare@5.20261217.1` e `@cloudflare/vite-plugin@2.2.3`, as últimas versões, pinam `ws@8.23.1`; a correção completa só existe na 8.23.4 | Todas as cópias dos dois pais pedirem `ws@>=8.23.4` e resolverem uma versão sem advisories após remover os overrides |

### Compatibilidade dos consumidores

Os consumidores de `qs` com ranges compatíveis resolvem pelo lockfile, sem
override. `express@4.22.3` e `body-parser@1.20.8` aceitam `qs@~6.16.0`;
confira os ranges com `pnpm view express@4.22.3 dependencies.qs` e
`pnpm view body-parser@1.20.8 dependencies.qs`. O override de `satori` preserva
os outros consumidores de `fflate`.

Os dois overrides de major cruzado usam só APIs que sobreviveram ao bump, conferido
em 2026-10-23: `@tailwindcss/typography` chama `astSync`, `selector()` e `remove()`
(`grep -n "parser" node_modules/@tailwindcss/typography/src/utils.js`), e
`micromark-extension-math` chama `katex.renderToString`
(`grep -n katex node_modules/.pnpm/node_modules/micromark-extension-math/lib/html.js`).

Os overrides de `minimatch` cruzam o major 10 → 11, que removeu `makeRe()`,
`Minimatch#regexp`, `matchOne()`, `debug` e a classe `AST`. Os dois pais usam só
`minimatch()`, `new Minimatch()`, `.match()`, `.hasMagic()`, `.negate` e `.pattern`,
conferido em 2026-11-10
(`grep -rn "minimatch\|Minimatch\|matcher\." node_modules/.pnpm/{@typescript-eslint+typescript-estree@*,@stryker-mutator+core@*}/node_modules/*/{lib,dist}`).
A cópia `minimatch@3.1.5` dos plugins de ESLint fica fora do range afetado (`>=7.0.0`).
