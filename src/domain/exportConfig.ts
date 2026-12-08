/**
 * The style rules of Export DOCX (Settings → Export): which textboxes that are not headings are
 * paragraphs, comments or meta, by font size and style. Headings are the heading rule's
 * (`headingRule.ts`), never the style's.
 */
export type StyleRequirement = 'any' | 'yes' | 'no';

export type RoleRuleConfig = {
  minFontSize: number;
  maxFontSize: number;
  bold: StyleRequirement;
  italic: StyleRequirement;
  border: StyleRequirement;
};

export type ExportClassificationConfig = {
  paragraph: RoleRuleConfig;
  comment: RoleRuleConfig;
  meta: RoleRuleConfig;
};

export const DEFAULT_EXPORT_CLASSIFICATION_CONFIG: ExportClassificationConfig = {
  paragraph: {
    minFontSize: 30,
    maxFontSize: 200,
    bold: 'any',
    italic: 'no',
    border: 'any',
  },
  comment: {
    minFontSize: 30,
    maxFontSize: 200,
    bold: 'any',
    italic: 'yes',
    border: 'any',
  },
  meta: {
    minFontSize: 15,
    maxFontSize: 29,
    bold: 'any',
    italic: 'any',
    border: 'any',
  },
};
