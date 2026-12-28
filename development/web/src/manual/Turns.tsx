import { HELPERS, INGREDIENTS } from "../game/data";
import type { HelperType, IngredientType } from "../game/types";
import { Break, Copy, Figure, Heading, Nameplate, Ref, type Section } from "./print";

type PantryEntry = {
  id: IngredientType;
  description: string;
  // The two rows of chips have a different order from the ingredient panel.
  chip: [x: number, y: number, top: string, bottom: string];
};

export const pantry: PantryEntry[] = [
  { id: "egg", chip: [63.5, 382, "Morning-", "Fresh Eggs"],
    description: "Tookey shared these fresh eggs, gathered just this morning!" },
  { id: "fruit", chip: [145.5, 382, "Mixed", "Fruits"],
    description: "Juicy, delicately sweet fruits from the forests of Dream Land." },
  { id: "milk", chip: [229.5, 382, "Waddle Dee", "Farm Milk"],
    description: "Rich whole Nruff milk from Waddle Dee Farm. Pure happiness!" },
  { id: "sugar", chip: [313, 382, "Twinkle", "Sugar"],
    description: "Temperature and humidity give Pop Flower nectar crystals their color." },
  { id: "herb", chip: [63.5, 510, "Whispy", "Herb"],
    description: "Dried leaves from Whispy Woods. What a refreshing scent!" },
  { id: "berry", chip: [145.5, 510, "Mixed", "Berries"],
    description: "Bright, sweet-tart berries picked from the bushes of Dream Land." },
  { id: "butter", chip: [313, 510, "Rich", "Butter"],
    description: "Churned from rich Nruff milk at Waddle Dee Farm." },
  { id: "chocolate", chip: [229.5, 510, "Meteor", "Chocolate"],
    description: "Stars made with Popstar cacao. A favorite souvenir!" },
  { id: "wild", chip: [63.5, 637, "Universal Drop", ""],
    description: "A Miracle Fruit seasoning said to take on any flavor!" },
];

const moves: [Section, number, number, string, string][] = [
  ["take", 130, 186, "Take any 3 chips.", ""],
  ["use", 310, 112, "Use your", "ingredients."],
  ["refill", 493, 190, "Draw from the pouch", "to refill the main board."],
  ["pass", 730, 210, "Pass the pouch to the", "player on your left."],
];

const helpers: [HelperType, number, string, string][] = [
  ["kirby", 1118, "You can take every ingredient left on the main board!", ""],
  ["dedede", 1186, "You can take 3 extra ingredients. Score 2 points for each ingredient",
    "you take this turn and use on your own sweet!"],
  ["meta", 1253, "You can take 3 extra ingredients. Score 3 points for each ingredient",
    "you take this turn and give to another player."],
  ["bandana", 1320, "Take 2 Universal Drops from the supply.", ""],
];

export function Turns() {
  return (
    <>
      <Heading x={77} y={52} color="pink" section="cards">Cards and Chips</Heading>
      <Copy x={31} y={97} role="h3" size={17.5}>Sweet Cards (36 kinds)</Copy>
      <Figure box={[25, 107, 294, 206]} alt="The Twinkle Peach Cookie is worth 4 points. It needs 1 Mixed Fruits chip, 2 Morning-Fresh Eggs chips and 1 Rich Butter chip. The fruit is circled in red.">
        <Nameplate id={36} x={180} y={296} size={8.8} width={124} />
      </Figure>
      <Copy x={319} y={101} width={611}>Sweet Cards come in 4 colors—pink, blue, yellow, and brown.</Copy>
      <Copy x={319} y={140} width={611} size={16.7}>
        The card shows which of the 8 ingredients you’ll need and how many of each.<Break />
        A red circle marks a key ingredient for this sweet.<Break />
        See <em><Ref to="use">“Use Your Ingredients” (How to Play 1, step 2)</Ref></em> on page 3.
      </Copy>
      <Copy x={319} y={230} width={611}>
        <span className="print-only">Finish this sweet to earn this many points.</span>
        <span className="reading-only">Finish the Twinkle Peach Cookie to earn the 4 points shown on its card.</span>
      </Copy>
      <Copy x={319} y={268} width={622} size={16.6}>
        Line up your finished cards. Can you make a heart with matching characters?<Break />
        Good things happen if you do! See <em><Ref to="party">How to Play 4 • The Sweets Party</Ref></em>.
      </Copy>

      <Copy x={31} y={334} role="h3" size={16.5} width={321} section="ingredients">Ingredients (8 kinds + 1 special)</Copy>
      <Copy x={105} y={626} gap={25} width={195} size={15.5}>
        A Universal Drop can take<Break />the place of any ingredient!
      </Copy>
      <div className="book-pantry">
        <Copy x={377} y={342} role="h3" size={16.5} kind="pantry-title" width={169}>Today’s Ingredients</Copy>
        <Copy x={552} y={343} size={14.2} kind="pantry-title" width={383}>Wholesome sweets start with the best of Dream Land!</Copy>
        {pantry.map(({ id, description, chip: [x, y, top, bottom] }, index) => {
          const label = id === "wild" ? "Universal Drop" : INGREDIENTS[id].label;
          const baseline = 369.5 + index * 23.1;
          return (
            <div className="book-pantry-entry" key={id}>
              <Figure box={[x-35, y-35, 70, 70]} scale={0.85} alt="" />
              <Copy x={x} y={y + (bottom ? 54 : 57)} center size={id === "wild" ? 14.2 : 14}
                gap={18} kind="print-only" width={bottom ? 82 : 111}>
                {top}{bottom && <><Break />{bottom}</>}
              </Copy>
              <Copy x={391} y={baseline} size={12.05} width={136} kind="pantry-name">{label}</Copy>
              <Copy x={536} y={baseline} size={12.15} width={index < 6 ? 396 : 320} kind="pantry-note">{description}</Copy>
            </div>
          );
        })}
      </div>

      <Copy x={306} y={600} role="h3" size={16.1} width={187} section="guests">Guest Cards (20 kinds)</Copy>
      <Figure box={[301, 611, 192, 130]} alt="Blade Knight’s brown heart has a 2 on it." />
      <Copy x={501} y={609} width={433} size={16}>
        Use these at the <b className="party">Sweets Party</b> at the end of the game.<Break />
        Guest Cards come in pink, blue, yellow, and brown.<Break />
        Each color tells you which sweets the guest likes best.
      </Copy>
      <Copy x={501} y={696} width={433} size={16}>
        For each sweet you’ve finished in the guest’s color,<Break />
        you score the number of points in the heart.
      </Copy>

      <Heading x={77} y={772} section="turn">How to Play 1 • Your Turn in Sweets Making</Heading>
      <Copy x={30} y={816} width={897}>The player with the pouch goes first. Take turns clockwise. Here’s what to do on your turn.</Copy>
      <div className="book-turn-strip">
        {moves.map(([to, x, width, first, last], i) => (
          <Copy x={x} y={last ? 877.5 : 893} center size={15.8} gap={22} width={width} key={to} kind="move">
            <Ref to={to}><span className="reading-only">{i+1}. </span>{first}{last && <><Break />{last}</>}</Ref>
          </Copy>
        ))}
      </div>
      <Copy x={63} y={942} section="take" role="h3" size={18} kind="subhead">
        <span className="reading-only">1. </span>Take Any 3 Chips
      </Copy>
      <Copy x={30} y={977} width={885}>
        Choose <em>any 3 chips</em> from the main board.<Break />
        If you take a helper chip, that friend will pitch in!<Break />
        <em>Use your helper’s power right away, before you place any ingredients.</em>
      </Copy>
      <Copy x={73} y={1070} section="helpers" role="h3" size={18}>Meet the Helpers</Copy>
      {helpers.map(([id, y, first, last]) => (
        <div className="book-helper" key={id}>
          <Figure box={[52, y-26, 52, 52]} alt="" />
          <Copy x={174} y={id === "bandana" ? y-11.5 : y} size={16.2} gap={23} width={114} center kind="helper-name">
            {id === "bandana" ? <>Bandana<Break />Waddle Dee</> : HELPERS[id].label}
          </Copy>
          <Copy x={248} y={last ? y-12.5 : y} size={16.4} gap={25} width={595}>
            {first}{last && <><Break />{last}</>}
          </Copy>
        </div>
      ))}
      <Copy x={29} y={1375} size={15.8} width={869} kind="aside-ink">
        Wait until the end of <Ref to="refill">step <b className="reverse-number">3</b></Ref> to put your helper back in the pouch so the same helper won’t pop right back out!
      </Copy>
    </>
  );
}
