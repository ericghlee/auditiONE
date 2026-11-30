# auditiONE

Player web simples para audições musicais com faixas separadas por instrumento (saída do UVR5 / `htdemucs_6s`).

## Como publicar no GitHub Pages

1. Coloque uma subpasta para cada música dentro de `public/songs/` (ex.: `public/songs/Quero Jesus/*.mp3`).
2. Crie um repositório no GitHub e faça push do projeto na branch `main`.
3. No GitHub, acesse **Settings → Pages** e em **Build and deployment → Source** selecione **GitHub Actions**.
4. O workflow em `.github/workflows/deploy-pages.yml` gera automaticamente o `public/songs.json` e publica o site.

## Como rodar localmente

```bash
npm start
```

Depois acesse `http://localhost:3000`.
