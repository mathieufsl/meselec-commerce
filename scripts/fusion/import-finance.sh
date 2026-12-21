#!/usr/bin/env bash
# Importe le code de meselec-finance dans l'appli fusionnée (src/finance, src/routes/finance).
# Rejouable : sert à reprendre le travail fait dans meselec-finance pendant la transition.
# Usage : scripts/fusion/import-finance.sh [chemin/vers/meselec-finance]
# Les corrections de types propres à la fusion sont ensuite réappliquées par
# scripts/fusion/finance-type-fixes.patch (git apply --3way).
set -euo pipefail
F="${1:-$HOME/meselec-finance}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

rm -rf src/finance/components src/finance/lib src/finance/hooks src/finance/data src/finance/test
mkdir -p src/finance/components src/finance/test
cp -R "$F/src/components/daf" "$F/src/components/treso" src/finance/components/
cp -R "$F/src/lib" src/finance/lib
cp -R "$F/src/hooks" src/finance/hooks
cp -R "$F/src/data" src/finance/data
# Tests tréso : renommés en .cases.ts, exécutés par vitest via src/test/financeTreso.test.ts.
for t in "$F"/tests/treso/*.test.ts; do b=$(basename "$t"); cp "$t" "src/finance/test/${b%.test.ts}.cases.ts"; done
cp "$F/tests/treso/assert.ts" src/finance/test/assert.ts
# Fichiers communs ou propres à l'ancienne appli : on garde ceux de l'appli fusionnée.
rm -f src/finance/lib/utils.ts src/finance/lib/error-capture.ts src/finance/lib/error-page.ts \
  src/finance/lib/lovable-error-reporting.ts src/finance/lib/meselecApps.ts src/finance/hooks/use-mobile.tsx

# Routes : / -> /finance, /admin -> /finance/reglages (le layout finance/route.tsx est propre à la fusion).
find src/routes/finance -name '*.tsx' ! -path src/routes/finance/route.tsx -delete 2>/dev/null || true
mkdir -p src/routes/finance
cp "$F/src/routes/index.tsx" src/routes/finance/index.tsx
for f in tresorerie chantiers briefing situation forecast; do cp "$F/src/routes/$f.tsx" "src/routes/finance/$f.tsx"; done
cp -R "$F/src/routes/analytique" "$F/src/routes/postes" src/routes/finance/
cp "$F/src/routes/admin.tsx" src/routes/finance/reglages.tsx

FILES=$(find src/finance src/routes/finance \( -name '*.ts' -o -name '*.tsx' \) ! -path src/routes/finance/route.tsx)
# Imports : le code finance passe sous @/finance, l'UI et Supabase restent communs.
echo "$FILES" | tr '\n' '\0' | xargs -0 perl -pi -e '
  s{"\@/lib/utils"}{"\@/LIBUTILS"}g; s{"\@/lib/}{"\@/finance/lib/}g; s{"\@/LIBUTILS"}{"\@/lib/utils"}g;
  s{"\@/components/(daf|treso)}{"\@/finance/components/$1}g;
  s{"\@/hooks/use-mobile"}{"\@/HOOKMOBILE"}g; s{"\@/hooks/}{"\@/finance/hooks/}g; s{"\@/HOOKMOBILE"}{"\@/hooks/use-mobile"}g;
  s{"\@/data/}{"\@/finance/data/}g;'
# Chemins : préfixe /finance.
echo "$FILES" | tr '\n' '\0' | xargs -0 perl -pi -e '
  s{(["\x27`])/(tresorerie|chantiers|postes|analytique|situation|forecast|briefing)(?=[/"\x27`?#\$])}{$1/finance/$2}g;
  s{(["\x27`])/(admin|reglages)(?=["\x27`?#])}{$1/finance/reglages}g;'
perl -pi -e 's|createFileRoute\("/"\)|createFileRoute("/finance/")|' src/routes/finance/index.tsx
perl -pi -e 's{redirect\(\{ to: "/" \}\)}{redirect({ to: "/finance" })}' src/routes/finance/briefing.tsx
perl -pi -e 's{if \(pathname === "/" \|\| pathname === ""\) return null;}{if (pathname === "/finance" || pathname === "/finance/") return null;}' src/finance/lib/dafModules.ts
perl -pi -e 's{p === "/", label: "Accueil", to: "/"}{p === "/finance" || p === "/finance/", label: "Accueil", to: "/finance"}; s{\{ label: "Accueil", to: "/" \}}{\{ label: "Accueil", to: "/finance" \}}; s{if \(pathname === "/"\)}{if (pathname === "/finance" || pathname === "/finance/")}' src/finance/lib/dafBreadcrumb.ts
echo "Import finance OK depuis $F ($(cd "$F" && git rev-parse --short HEAD), $(cd "$F" && git status --porcelain | wc -l | tr -d ' ') fichiers non commités)"

# Mise en forme et corrections automatiques du lint (prettier, prefer-const) sur le code importé.
npx eslint --fix src/finance src/routes/finance >/dev/null 2>&1 || true

# Edge functions Finance (même projet Supabase) : daf-bridge, daf-invite. _shared/rateLimit.ts de Finance
# est un sur-ensemble de celui de Commerce (ajoute getEnvInt).
for fn in daf-bridge daf-invite; do rm -rf "supabase/functions/$fn"; cp -R "$F/supabase/functions/$fn" supabase/functions/; done
cp "$F/supabase/functions/_shared/rateLimit.ts" supabase/functions/_shared/rateLimit.ts
# Migrations et cockpit Finance : archivés, jamais exécutés par `supabase db push` (voir supabase/_archive/finance/README.md).
mkdir -p supabase/_archive/finance
rm -rf supabase/_archive/finance/migrations supabase/_archive/finance/cockpit-functions
cp -R "$F/supabase/migrations" supabase/_archive/finance/migrations
mkdir -p supabase/_archive/finance/cockpit-functions
cp -R "$F/supabase/functions/cockpit-cron" "$F/supabase/functions/cockpit-webhook" "$F/supabase/functions/_shared" supabase/_archive/finance/cockpit-functions/
npx prettier --write supabase/functions/daf-bridge supabase/functions/daf-invite supabase/functions/_shared/rateLimit.ts >/dev/null 2>&1 || true
