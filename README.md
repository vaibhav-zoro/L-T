# Fabrication tracker

A web app that follows steel units from the stores to erection. It reads your Excel files, matches plates and bars to cutting nests, plans the dates, gives each station its work, and writes the reports.

![Overview page with made-up data](docs/overview.png)

## What it does

| Page | Use |
| --- | --- |
| Overview | A line map of all stages, with what is being built, what is missing and what can be done now |
| Units | Every unit in priority order, and each panel with its material, cutting and assembly |
| Missing | Every missing file, drawing, plate and quantity, with what stops work first |
| Files | Upload of the stock list, fabrication file, unit part lists, report format, priority sheet and drawings |
| Materials | The plate or bar for each nest, shortages, added stock and offcuts |
| Schedule | Planned, actual and expected dates, daily norms, bays and unit priority |
| Work | Start, finish and hold for each station, with automatic times |
| Performance | One dashboard for the whole project and one for each user |
| Reports | Five reports and an activity log, with Excel downloads |

Each page that calculates something ends with **How this page is worked out**.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer.

```sh
npm install
npm run build
npm start
```

Open http://localhost:3000. The first person to open it creates the central planning account, so do this before you share the address. Then add an account for each station under **Team**. Central planning can pick another user under **Viewing as** to see and do what that user can.

To look around first, press **See an example**. It uses made-up data and saves nothing.

### With Docker

```sh
docker build -t fabrication-tracker .
docker run -p 3000:3000 -v tracker-data:/data -e TZ=Asia/Kolkata fabrication-tracker
```

### Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port of the web server |
| `DATA_DIR` | `./data` | Folder for the database and drawings. Back up this folder. |
| `TZ` | system | Time zone that decides when a day ends |
| `TRUST_PROXY` | off | Set to `1` behind an HTTPS proxy |

Use HTTPS when people sign in from outside your own network.

## The main rules

1. **Material.** A nest named after a stock code gets that plate. Otherwise the app picks the smallest free offcut or plate of the same thickness and an allowed grade that fits. Central planning confirms each match. After every upload the app checks confirmed plates again.
2. **Order.** Units go by planned date. Nests follow the priority sheet, if there is one.
3. **Dates.** A stage starts when the stages before it are finished and a bay is free. It lasts its quantity divided by the daily norm.
4. **Ready.** An item can start when everything it is made from is finished.
5. **Progress.** Each stage counts by its planned working days, and each unit by its weight.

## For developers

```
src/core     The rules: reading files, matching, planning, progress, reports. No browser or server code.
src/app      The pages, in React
server       The web server and SQLite database
test         Tests with made-up data
```

Run `npm run dev:server` in one terminal and `npm run dev` in another for a live preview on port 5173. `npm test` runs the tests. `npm run check` checks the types.

Do not commit project files. Excel files and the `data` folder are ignored by Git.
