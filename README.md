# HMX 2.0 CRex Concept Site

Static concept site for repositioning HMX around CRex as an explainable AI decision harness for mission-critical systems.

## Local Preview

Run from this folder:

```bash
python3 -m http.server 4184
```

Then open:

```text
http://127.0.0.1:4184/
```

## Render Hosting

This repo includes `render.yaml` for Render Blueprint deployment as a static site.

- Build command: none
- Publish directory: `.`
- Static entry file: `index.html`

After the GitHub repo is connected to Render, create a new Blueprint from this repository and Render will use the included configuration.
