import type {TextboxMeasurementCalibration} from './textboxLayout';
import type {TextSegment} from './textPages';
import type {EdgeShift} from './edgeShift';
import type {ParagraphResult} from './markerDiff';
import type {RecognitionStatus} from './penEditModel';
import type {PenEditKind} from './penEditTags';
import type {NoteRow, PageParagraph} from './notes/noteRows';
import type {Rect} from './textboxModel';
import type {LevelStyles, NewTextboxStyle} from './importSettings';
import type {PunctuationChar} from './marks/shapes/punct';
import type {CaretInsertMode} from './marks/place/point';
import type {SwapZones} from './marks/place/swap';
import type {ToDecideItem} from './marks/toDecide';

/**
 * Types of the edit-marker recognition: what the preview shows, the plan that is applied, and the
 * stages in between (stroke statistics, delete candidates, text mutations).
 * The candidate types are generic over the element type, so the flow keeps its SDK elements in
 * them while the pure logic reads only what `textboxModel.ts` describes.
 */

export type EditMarkerOperationKind = 'delete' | 'replace';

/**
 * What a change in the review does; an insertion comes only from a pen edit: 'insert' into a
 * paragraph at its caret, 'newParagraph' as a paragraph of its own between two. 'split': a
 * paragraph break from a < or > or a step mark with its second upright; 'space': a caret with a
 * cross; 'swap': two parts side by side change places (technical-design-swap-space-marks.md);
 * 'closeUp': an arc removes the space between two words; 'punct': a caret with a filled circle
 * puts in a punctuation mark (technical-design-fine-marks.md).
 */
export type ChangeKind =
  | EditMarkerOperationKind
  | 'insert'
  | 'newParagraph'
  | 'split'
  | 'space'
  | 'swap'
  | 'closeUp'
  | 'punct'
  | 'join';

/**
 * Two paragraphs joined by two close-up arcs (technical-design-fine-marks.md §7): the operation's
 * textbox is the upper one; the lower one's text is added to it and the lower textbox goes.
 */
export type JoinInfo = {
  belowUuid: string;
  belowNumInPage: number;
  /** The dash ending the upper paragraph, which the "Also remove" toggle takes; '' when none. */
  hyphen: string;
  /** The user's choice in the review: the dash goes and no space is put between. */
  removeHyphen: boolean;
};

/** A close-up's gap, and the punctuation at it the "Also remove" toggle would take. */
export type CloseUpInfo = {
  gapStart: number;
  gapEnd: number;
  /** The punctuation run at the gap: `from`–`to` covers it and the gap; empty text when none. */
  punct: {from: number; to: number; text: string};
  /** The user's choice in the review. */
  removePunct: boolean;
  /** Two arcs across a line wrap: the line's end joined to the next line's start. */
  wrap?: boolean;
};

/**
 * A punctuation circle: where its caret points, and what was read in it. `char` null: not read
 * (the row waits for the user's pick). 'own': the plugin's reading; 'picked': the user's quick pick.
 */
export type PunctInfo = {
  offset: number;
  mode: CaretInsertMode;
  char: PunctuationChar | null;
  source: 'own' | 'picked' | 'none';
  /** The plugin couldn't tell `,` from `'`; the place decided. */
  tie: boolean;
};

/** A swap's parts in its textbox's original text, and how its text is made. */
export type SwapInfo = {
  zones: SwapZones;
  /** Move a sentence's capital to the new first word (the user's choice in the review). */
  fixCase: boolean;
  /** Whether "Fix capitals" applies to this swap; set by the assembly. */
  capsAvailable: boolean;
  /** Set by the assembly when the swap waits for a change inside it (its operation ids). */
  waitingFor?: string[];
};

/**
 * Where a pen edit's text stands in the review (technical-design-pen-edits.md §3.6): recognizing
 * (or waiting for it), ready to apply, or recognized without usable text.
 */
export type PenOperationStatus = 'recognizing' | 'ready' | 'failed' | 'empty';

export type EditMarkerHighlightRange = {
  start: number;
  end: number;
};

/** The pen edit whose text a change puts in, and its number on the page. */
export type ChangeOwner = {
  penEditId: string;
  number: number | null;
  /** Tagged text inserted right here: its ring shows the pin, not a number or "?". */
  here?: boolean;
};

/**
 * One change a mark makes (technical-design-consolidation-package-3.md §4.1), as pass 2 placed it:
 * its textbox, its range in the textbox's original text, the strokes it takes, and the kind's own
 * data. A new paragraph's textbox is `new:<pen edit id>`, with the paragraph above as `numInPage`.
 */
export type Change = {
  id: string;
  kind: ChangeKind;
  uuid: string;
  numInPage: number;
  lineIndex: number;
  range: TextMutationRange;
  /** The page's mark strokes it takes (by number). */
  strokes: number[];
  owner?: ChangeOwner;
  /** An insertion at a caret: how its text joins the words around it. */
  insertMode?: CaretInsertMode;
  /** Set when the place was a close call: why it is worth a look, one sentence above "Looks right". */
  uncertain?: string;
  swap?: SwapInfo;
  closeUp?: CloseUpInfo;
  punct?: PunctInfo;
  join?: JoinInfo;
  /** A slash: the change is one letter. */
  letter?: boolean;
};

/**
 * A change as the review shows it: the change with what the assembly found - where it starts
 * after the user's nudges, the pen edit's text and where it stands, the edges for Adjust, and the
 * kind's data as chosen (a punctuation picked, a dash removed, capitals fixed).
 */
export type ReviewChange = Change & {
  /** Where it starts in the textbox's original text, after the nudges (the review jumps there). */
  textStart: number;
  penStatus?: PenOperationStatus;
  replacementText?: string;
  /** A replacement: the original text it takes out, after the nudges (the panel's "old → new"). */
  replacedText?: string;
  /** A ready change: the words it touches before and after it (`kinds/common.ts` changeOutline). */
  outline?: {before: string; after: string};
  /** Changes inside a textbox: the edge control's view. */
  edgeView?: EdgeView;
  /** A change made inside a swapped part: the swap's id. */
  insideSwap?: string;
};

export type EditMarkerPreview = {
  /** Set when a textbox font couldn't be read and word positions were measured in a standard font. */
  fontWarning: string | null;
  /** Every change, in reading order: by textbox, then by place. */
  changes: ReviewChange[];
  /** What the review can't make a change of on its own (technical-design-mark-dialogue.md §5.2). */
  toDecide: ToDecideItem[];
  canApply: boolean;
  applyPlan: EditMarkerApplyPlan | null;
  /** The analysis the preview is assembled from; re-assembled when a pen edit's text changes. */
  base: MarkerPreviewBase | null;
  /** The pen edits in this review, in list order. */
  penEdits: PenEditView[];
  /** Pen edits still waiting for their text (being recognized, or not recognized). */
  pendingCount: number;
  /** Each changed textbox as it will read (by uuid) and how many changes make it so. */
  results: Record<string, ParagraphResult & {changes: number}>;
  /** The paragraphs insertions between paragraphs create, with their place (the page view). */
  newParagraphs?: NewParagraphDraft[];
  /** The ready joins, in the order they apply: the lower paragraph's text goes into the upper one. */
  joins?: Array<{opId: string; upperUuid: string; lowerUuid: string; removeHyphen: boolean}>;
  /**
   * Every textbox of the page, in reading order (the page view,
   * technical-design-page-review.md §14); set by the page reading, kept when the preview is
   * assembled again.
   */
  pageText?: PageText;
};

export type PageText = {textboxes: PageTextbox[]};

/** One textbox of a page as the Review's page view draws it. */
export type PageTextbox = {
  uuid: string;
  numInPage: number;
  text: string;
  rect: Rect;
  fontSize: number;
  fontPath: string | null;
  bold: boolean;
  heading: boolean;
  region: 'text' | 'aside';
};

/** A new paragraph an insertion creates, where it goes and how it looks. */
export type NewParagraphDraft = {
  opId: string;
  segments: TextSegment[];
  aboveNumInPage: number | null;
  belowNumInPage: number | null;
  left: number;
  width: number;
  fontSize: number;
  fontPath: string | null;
  bold: boolean;
  /** "Insert right here" as a new textbox: its top, where the handwriting is. */
  top?: number;
};

/** A pen edit's text as the review knows it. */
export type PenTextState = {
  status: RecognitionStatus | 'recognizing';
  text: string;
  correctedText: string | null;
  /** Character nudges of the change's edges, stored with the pen edit. */
  edges: EdgeShift | null;
  /** Recognize again read nothing usable: the earlier text stays (technical-design-review-speed.md §6.1). */
  keptEarlier?: boolean;
};

/** One edge of a change for the edge control: its name and the characters on each side. */
export type EdgePoint = {label: string; before: string; after: string};

/**
 * A change's edges after the nudges (technical-design-manuscript.md §4.4): one (Place), two
 * (Start, End) or three for a swap (Start of A, A | B, End of B), and the text around it as it
 * will read.
 */
export type EdgeView = {
  edges: EdgePoint[];
  result: string;
};

/** A tagged snippet as the review shows it. */
export type PenEditView = {
  id: string;
  kind: PenEditKind;
  /** Null for text without a mark ("?"). */
  number: number | null;
  pictureUri: string | null;
};

/** An affected textbox as read for the preview (a TextMutationPlan without the new text). */
export type MarkerTextboxBase = Omit<TextMutationPlan, 'nextText' | 'nextTextRect'>;

/**
 * An insertion whose caret is in the space between two paragraphs: a new textbox there, as wide
 * as the paragraph above (or below), in the style its text asks for (`newTextboxStyle`). Its top
 * and the push of the paragraphs below are worked out at apply, once its height is measured.
 */
export type InsertionDraft = {
  penEditId: string;
  number: number | null;
  left: number;
  width: number;
  /** The styles of Settings → Layout when the page was read. */
  styles: LevelStyles;
  aboveNumInPage: number | null;
  belowNumInPage: number | null;
  aboveRect: Rect | null;
  belowRect: Rect | null;
  /** Set for "Insert right here": 'newBox' when it is a new textbox where the handwriting is. */
  here?: 'gap' | 'newBox';
  /**
   * Placed from the index when the card opened, before its page was read again
   * (technical-design-review-fresh-on-open.md §2.3): shown, never applied; the check replaces it.
   */
  provisional?: true;
};

/** Everything the review needs that doesn't change while pen edits are recognized or corrected. */
export type MarkerPreviewBase = {
  notePath: string;
  page: number;
  changes: Change[];
  toDecide: ToDecideItem[];
  /** The points of the page's mark strokes by number (flat x,y), for the pictures of To decide. */
  markPoints: Record<number, number[]>;
  textboxes: MarkerTextboxBase[];
  insertions: InsertionDraft[];
  penEdits: PenEditView[];
  /** The pen edits' text as stored when the page was read. */
  penStates: Record<string, PenTextState>;
  /** The page's comments and images, each with its paragraph (technical-design-comments-images.md §5.1). */
  notes?: NoteRow[];
  /** The page's textboxes as paragraphs a note may belong to, in reading order. */
  paragraphs?: PageParagraph[];
};

/** A ready new paragraph as applied. */
export type InsertionPlan = {
  penEditId: string;
  text: string;
  left: number;
  width: number;
  style: NewTextboxStyle;
  aboveRect: Rect | null;
  belowRect: Rect | null;
};

export type StrokeStats = {
  points: Array<{x: number; y: number}>;
  rect: Rect;
  width: number;
  height: number;
  pathLength: number;
  directDistance: number;
  straightness: number;
  angleDeg: number;
  firstPoint: {x: number; y: number};
  lastPoint: {x: number; y: number};
  center: {x: number; y: number};
};

export type TextMutationPlan = {
  uuid: string;
  numInPage: number;
  layerNum: number;
  originalText: string;
  nextText: string;
  textRect: Rect;
  nextTextRect: Rect;
  fontSize: number;
  fontPath: string | null;
  textAlign: number;
  textBold: number;
  textItalics: number;
  textFrameWidthType: number;
  textFrameStyle: number;
  textEditable: number;
};

export type EditMarkerApplyPlan = {
  notePath: string;
  page: number;
  /** The ready changes (counted for the message and the backup). */
  changes: ReviewChange[];
  recognizedMarkerNums: number[];
  textMutations: TextMutationPlan[];
  /** Pen edits applied with this plan (their snippets, icons and numbers are removed). */
  penEditIds: string[];
  insertions: InsertionPlan[];
};

export type TextMutationRange = {
  kind: EditMarkerOperationKind;
  start: number;
  end: number;
  replacementText?: string;
  /** Shown only: a placeholder for a pen edit's text that isn't there yet. */
  pending?: boolean;
  /**
   * Set when the range joins two words on purpose (a close-up, a hyphen put into a gap): no space
   * is put back between them (technical-design-fine-marks.md §2.1).
   */
  joins?: boolean;
};

export type EditMarkerCalibration = TextboxMeasurementCalibration;
