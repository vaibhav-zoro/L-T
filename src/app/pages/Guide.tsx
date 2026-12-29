import type { ReactNode } from 'react';
import { useApp } from '../store.tsx';
import { Head, Link } from '../parts.tsx';
import type { Page } from '../../core/types.ts';

export function Guide() {
  const { openExample, example } = useApp(), step = (to: Page, name: string, text: ReactNode) => <li><div><h3>{name}</h3><p>{text}</p></div><Link to={to} className="">Open</Link></li>;
  return <><Head title="How to use the app" text="From an empty app to a finished report.">{!example && <button onClick={openExample}>See an example</button>}</Head>
    <section><h2>Central planning</h2><ol className="steps">
      {step('files', 'Add the files', 'Choose the stock list, fabrication file, unit part list and report format together. Add the priority sheet and drawings when you have them.')}
      {step('materials', 'Confirm the plates', 'The app has picked a plate or bar for each nest. Press Confirm all, or Change one. Where a material is short, press Add stock when it arrives.')}
      {step('schedule', 'Save the plan', 'Set the first working day and the bays. Enter supports and padeyes. Then press Save plan to fix the dates.')}
      {step('team', 'Give out the stages', 'Choose 6, 7 or 8 users, enter their names and check who records each stage.')}
      {step('overview', 'Follow the work', 'The line shows how far the steel has moved. Below it you see what is being built, what is missing and what can be done now.')}
      {step('reports', 'Send the reports', 'Each report downloads in Excel. The first one is in the proposed report format.')}</ol></section>
    <section><h2>Station users</h2><ol className="steps">
      {step('work', 'Start', 'Open My work. The Ready list holds what you can do now, in order. Press Start when the work begins. Tick several items to start them together.')}
      {step('work', 'Finish', 'Press Finish when the work is done. The time is recorded for you. The cutting shop can save an offcut here.')}
      {step('work', 'Hold', 'If something stops you, press Hold and choose a reason. Everyone then sees it. Press Resume to go on.')}
      {step('performance', 'Check your own numbers', 'Your dashboard shows your output, what is late, who you wait for and who waits for you.')}</ol></section>
    <section><h2>Words used here</h2><dl className="words">{([['Nest', 'The parts cut from one plate or one bar.'], ['Panel', 'A deck or bulkhead section made from nests and subassemblies.'], ['GRIN', 'The number of a delivery in the stock list.'], ['Norm', 'How much a stage should finish in one working day.'], ['Bay', 'A place where a stage can work on one unit at a time.'], ['Workfront', 'Work that has its drawings and material and can go on.'], ['Offcut', 'The useful rest of a plate after cutting.']] as const).map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></section>
    <p className="dim">Each page ends with a section that explains how its results are worked out.</p></>;
}
