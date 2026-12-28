/** Waits this long, to give NOTE time for something it doesn't report. */
export const pause = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
