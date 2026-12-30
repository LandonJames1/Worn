import type { ReactNode } from 'react';
import type { Measure } from '../../shared/style';
import { Sheet } from './ui';

// How to take each body measurement. The owner asked for these instructions, with pictures. The rest of the app has no help text.
// The pictures are drawn here. The tape is always the one colored line.
const FRONT = {
  body: 'M84 50C84 58 82 62 74 65C62 69 47 71 41 80C36 88 37 101 35 114L29 152C27 163 24 174 21 186C19 194 18 203 22 205C27 207 30 199 32 190C36 176 41 163 44 151L52 113C55 126 57 137 57 148C57 158 53 167 52 178C50 199 53 226 56 250C58 262 56 274 57 288L63 338C63 344 58 349 58 353C62 357 76 356 77 351C78 344 76 338 77 330L82 288C84 270 86 240 89 208Q90 200 91 208C94 240 96 270 98 288L103 330C104 338 102 344 103 351C104 356 118 357 122 353C122 349 117 344 117 338L123 288C124 274 122 262 124 250C127 226 130 199 128 178C127 167 123 158 123 148C123 137 125 126 128 113L136 151C139 163 144 176 148 190C150 199 153 207 158 205C162 203 161 194 159 186C156 174 153 163 151 152L145 114C143 101 144 88 139 80C133 71 118 69 106 65C98 62 96 58 96 50Z',
  head: 'M90 8C102 8 108 17 107 30C106 43 99 53 90 53C81 53 74 43 73 30C72 17 78 8 90 8Z',
};
// Facing right.
const SIDE = {
  body: 'M81 48C80 57 76 62 69 68C60 76 57 90 58 104C59 118 66 130 67 142C67 153 58 160 56 174C54 187 60 197 62 210C64 230 66 246 65 262C62 280 66 306 68 334C68 342 65 348 66 353C76 356 95 356 104 353C104 347 92 344 87 337C86 306 92 284 92 262C94 240 101 214 103 190C104 172 104 160 104 148C105 136 109 122 110 106C110 90 106 78 99 68C96 63 96 58 97 54Z',
  arm: 'M76 80C70 92 72 108 76 124C79 138 82 148 88 160L100 186C104 194 110 200 113 197C116 194 112 186 109 178L97 148C93 136 94 118 95 104C96 90 94 80 88 76C83 74 79 75 76 80Z',
  head: 'M88 8C101 7 108 16 108 26C108 31 113 34 112 37C111 39 108 39 108 42C108 50 103 54 96 54C84 54 73 44 73 29C73 16 78 9 88 8Z',
};
type Line = { y: number; from: number; to: number };
const Around = ({ y, from, to }: Line) => {
  const [middle, half] = [(from + to) / 2, (to - from) / 2];
  return <><path className="behind" d={`M${from} ${y}A${half} 5 0 0 1 ${to} ${y}`} /><path className="tape" d={`M${from} ${y}A${half} 5 0 0 0 ${to} ${y}`} /><circle className="end" cx={middle} cy={y + 5} r="2.6" /></>;
};
const Drawing = ({ box, says, children }: { box: string; says: string; children: ReactNode }) => (
  <figure><svg viewBox={box} role="img" aria-label={says}>{children}</svg><figcaption>{says}</figcaption></figure>
);
const Front = () => <><path className="skin" d={FRONT.head} /><path className="skin" d={FRONT.body} /></>;
const Side = ({ arm = true }: { arm?: boolean }) => <><path className="skin" d={SIDE.head} /><path className="skin" d={SIDE.body} />{arm && <path className="skin" d={SIDE.arm} />}</>;
const Good = ({ x, y }: { x: number; y: number }) => <path className="good" d={`M${x} ${y}l5 5 9-11`} />;
const Bad = ({ x, y }: { x: number; y: number }) => <path className="bad" d={`M${x} ${y}l10 10M${x + 10} ${y}l-10 10`} />;

// The same body from the side, with the tape level and with it slipping down at the back.
const Level = ({ y, back, front, top }: { y: number; back: number; front: number; top: number }) => (
  <>
    <Drawing box={`30 ${top} 110 120`} says="Right: level all the way around"><Side arm={false} /><path className="tape" d={`M${back} ${y}L${front} ${y}`} /><Good x={118} y={top + 14} /></Drawing>
    <Drawing box={`30 ${top} 110 120`} says="Wrong: lower at the back"><Side arm={false} /><path className="tape" d={`M${back} ${y + 13}L${front} ${y - 3}`} /><Bad x={118} y={top + 9} /></Drawing>
  </>
);

type Guide = { name: string; pictures: ReactNode; steps: string[]; check: string[] };
export const GUIDES: Record<Measure, Guide> = {
  chest: {
    name: 'Chest',
    pictures: <><Drawing box="0 0 180 170" says="Across the fullest part, just under your armpits"><Front /><Around y={117} from={52} to={128} /></Drawing><Level y={110} back={58} front={110} top={45} /></>,
    steps: [
      'Take your shirt off, or wear a thin T-shirt. Stand in front of a mirror.',
      'Lift your arms a little and pass the tape around your back. Hold both ends in front of you.',
      'Slide the tape up until it sits right under your armpits. It should cross the fullest part of your chest, about level with your nipples.',
      'Turn sideways to the mirror. The tape must be level across your back and not slip down.',
      'Lower your arms to your sides. Breathe out normally and do not puff up your chest.',
      'Pull the tape until it touches your skin all the way around, with room for one finger under it.',
      'Read the number where the end of the tape meets the rest of it.',
    ],
    check: ['Measure twice. If the two numbers are more than half an inch apart, measure a third time.', 'If you can, have someone hold the tape level at your back.'],
  },
  waist: {
    name: 'Waist',
    pictures: <><Drawing box="0 60 180 170" says="Where your body bends, near your belly button"><Front /><circle className="mark" cx="90" cy="157" r="1.8" /><Around y={141} from={56} to={124} /></Drawing><Level y={142} back={66} front={105} top={85} /></>,
    steps: [
      'Lift your shirt or take it off, so the tape touches skin. Undo your pants if they sit high.',
      'Bend to one side. The crease that forms is your waist. It is usually level with your belly button or just above it.',
      'Stand up straight again and put the tape around you at that height.',
      'Look in the mirror from the side and make the tape level, front and back.',
      'Breathe out normally. Do not pull your stomach in.',
      'Pull the tape until it touches your skin all the way around, with room for one finger under it, and read the number.',
    ],
    check: ['This is often a bigger number than the waist size on your jeans. That is normal, because jeans sit lower and brands label them small.', 'Some size charts ask for the waist where your pants sit. If yours does, measure there for that chart.'],
  },
  hips: {
    name: 'Hips',
    pictures: <><Drawing box="0 105 180 170" says="Around the widest part of your hips"><Front /><Around y={180} from={51} to={129} /></Drawing><Level y={178} back={56} front={103} top={120} /></>,
    steps: [
      'Wear only underwear or thin shorts, and empty your pockets.',
      'Stand with your feet together and your weight on both legs.',
      'Turn sideways to the mirror and find the point where your butt sticks out the most. It is lower than most people expect, usually 7 to 9 inches below your waist.',
      'Put the tape around you at that height, over the fullest part of your butt.',
      'Check in the mirror that the tape is level, front and back.',
      'Pull it until it touches all the way around without pressing in, and read the number.',
    ],
    check: ['Move the tape up an inch, then down an inch. The biggest of the three numbers is the right one.'],
  },
  inseam: {
    name: 'Inseam',
    pictures: (
      <>
        <Drawing box="0 170 180 190" says="From the top of your inner leg to the floor"><Front /><path className="floor" d="M10 356H170" /><path className="tape" d="M90 206V354" /><circle className="end" cx="90" cy="206" r="2.6" /><circle className="end" cx="90" cy="354" r="2.6" /></Drawing>
        <Drawing box="10 170 150 190" says="With a book: back to the wall, book pulled up between your legs"><path className="wall" d="M54 160V356" /><path className="floor" d="M54 356H150" /><Side arm={false} /><path className="book" d="M54 208H102V216H54Z" /><path className="tape" d="M44 208V355" /><circle className="end" cx="44" cy="208" r="2.6" /><circle className="end" cx="44" cy="355" r="2.6" /></Drawing>
        <Drawing box="0 0 180 200" says="Or measure pants that fit: crotch seam to hem"><path className="cloth" d="M50 20H130L142 184H102L91 74Q90 70 89 74L78 184H38Z" /><path className="seam" d="M50 30H130" /><path className="tape" d="M89 74L78 184" /><circle className="end" cx="89.5" cy="73" r="2.6" /><circle className="end" cx="78" cy="184" r="2.6" /></Drawing>
      </>
    ),
    steps: [
      'You need a hardcover book, a pencil, and your tape. Take your shoes off and wear only underwear or thin shorts.',
      'Stand with your back against a wall and your feet about 6 inches apart.',
      'Put the book between your legs with its spine up and one short edge flat against the wall.',
      'Pull the book up until it presses gently where your legs meet, like a bike seat. Keep the edge flat on the wall so the book stays level.',
      'Hold the book still, and make a small pencil mark on the wall at its top edge. Then step away.',
      'Measure straight down from the mark to the floor. That number is your inseam.',
    ],
    check: ['To check it, lay pants that are the right length flat and measure the inside seam, from where the legs meet to the hem. This can be an inch or two shorter than the wall number, because pants end above the floor.', 'If the two are far apart, trust the pants.'],
  },
};
const BEFORE = [
  'Use a soft tape measure, the kind for sewing. A metal one does not bend around you.',
  'No tape? Wrap a string around the same place, pinch it where it meets, then lay it along a ruler.',
];

export function MeasureSheet({ measure, close }: { measure: Measure; close: () => void }) {
  const { name, pictures, steps, check } = GUIDES[measure];
  return (
    <Sheet heading={`Measure your ${name.toLowerCase()}`} close={close}>
      <div className="guide">
        <div className="pictures">{pictures}</div>
        <h3>What you need</h3>
        <ul>{BEFORE.slice(0, measure === 'inseam' ? 1 : 2).map((s) => <li key={s}>{measure === 'inseam' ? 'Any tape measure works for this one, also a metal one.' : s}</li>)}</ul>
        <h3>Steps</h3>
        <ol>{steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <h3>Check it</h3>
        <ul>{check.map((s) => <li key={s}>{s}</li>)}</ul>
      </div>
    </Sheet>
  );
}
