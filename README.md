# Kolonia Logiki

## Uruchomienie

Potrzebny jest Node.js 20.19 lub nowszy.

```
npm install
npm run dev
```

- `npm run build` – budowa do jednego pliku `dist/Kolonia-Logiki.html`, który otwiera się w przeglądarce
  bez serwera i bez internetu,
- `npm test` – testy automatyczne (Vitest),
- `npm run typecheck` – sprawdzenie typów.

## Struktura

- `src/engine` – silnik logiki: symulacja układu i wykrywanie oscylacji,
- `src/world` – świat maszyn i pojemników,
- `src/game` – połączenie świata z logiką i zasady podziemia,
- `src/campaign` – poziomy kampanii i sprawdzanie zadań,
- `src/store` – stan aplikacji, historia zmian i autozapis,
- `src/ui` – interfejs (React, SVG) i prowadzenie przewodów,
- `src/i18n` – teksty po polsku i angielsku.
