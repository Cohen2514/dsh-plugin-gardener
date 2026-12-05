import { createGardenerTool } from './lib/tool.js';

export const name = 'plugin-gardener';
export const inject = ['tools'];

export function apply(ctx) {
  const tool = createGardenerTool();
  ctx.effect(() => ctx.tools.register(tool));
}
