# Aniago Chiwendu Collins — Portfolio

A React + TypeScript + Tailwind CSS recreation of the portfolio layout, with a
working dark/light mode toggle (bottom of the sidebar).

## Setup

```bash
npm install
npm run dev
```

Then open the local URL Vite prints (usually http://localhost:5173).

## Build for production

```bash
npm run build
npm run preview
```

## Structure

```
src/
  components/
    Sidebar.tsx           sidebar nav + theme toggle
    Hero.tsx               "Hi, I'm..." intro section
    EngineeringSection.tsx section 01
    WebDevSection.tsx      section 02
    ArtSection.tsx         section 03 (gallery)
    ChessSection.tsx       section 04
  context/
    ThemeContext.tsx       dark/light mode (persisted to localStorage)
  data/
    portfolioData.ts        all editable copy: skills, projects, tools, artworks
  types.ts
  App.tsx
  main.tsx
  index.css
```

## Things to customize

- **Photo**: swap the placeholder square in `Hero.tsx` for `<img src="/your-photo.jpg" className="h-full w-full object-cover" />` (drop the image in `public/`).
- **Artwork thumbnails**: replace the gradient `div`s in `ArtSection.tsx` with real `<img>` tags once you have image files — the `artworks` array in `portfolioData.ts` is where titles/paths live.
- **Copy & stats**: all text content — bio, skills percentages, project list, CV link, chess rating — lives in `src/data/portfolioData.ts` and directly in the section components.
- **Colors**: the palette (background, panel, border, accent) is defined in `tailwind.config.js` under `theme.extend.colors`.
- **CV download / project links**: the "View My CV" and "View My Projects" buttons are currently non-linking `<button>`s — wire them up to real URLs or files as needed (e.g. `<a href="/cv.pdf" download>`).
