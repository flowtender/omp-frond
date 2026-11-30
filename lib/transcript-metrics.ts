/**
 * Sizes of transcript boxes that the components draw from these values and the row height estimator prices from them, so the two cannot drift apart.
 * Sizes set in the stylesheet or by Tailwind classes cannot be imported; `lib/row-height-estimate.ts` repeats those beside the rule that sets them.
 */

/** The user's message bubble; the cap keeps an abnormally long message from pushing the conversation off screen, and overflow scrolls inside it. */
export const USER_BUBBLE_MAX_HEIGHT = 300;
export const USER_BUBBLE_WIDTH_RATIO = 0.85;
export const USER_BUBBLE_PADDING_X = 12;
export const USER_BUBBLE_PADDING_Y = 8;
export const USER_BUBBLE_LINE_HEIGHT = 1.6;
/** Thumbnails of the images a user attached. */
export const USER_IMAGE_MAX_SIZE = 240;
/** An image the model replied with. */
export const REPLY_IMAGE_MAX_HEIGHT = 520;
/** The copy button under a reply, which sets the footer's height. */
export const REPLY_COPY_BUTTON_HEIGHT = 22;

/** The collapsed thinking card. */
export const THINKING_PADDING_X = 10;
export const THINKING_PADDING_Y = 6;
export const THINKING_FONT_SIZE = 11;
export const THINKING_LINE_HEIGHT = 1.5;

/** A tool card's header button. */
export const TOOL_HEADER_PADDING_X = 10;
export const TOOL_HEADER_PADDING_Y = 6;
export const TOOL_HEADER_FONT_SIZE = 12;

/** The command line of a shell card. */
export const SHELL_COMMAND_FONT_SIZE = 13;
export const SHELL_COMMAND_LINE_HEIGHT = 1.55;
