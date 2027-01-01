import type { OpenChartDocument } from '@openchart/ir';

export function createBlankInitialDocument(document: OpenChartDocument): OpenChartDocument {
  return {
    ...document,
    title: 'Untitled diagram',
    pages: Object.fromEntries(Object.entries(document.pages)
      .map(([id, page], index) => [id, { ...page, name: `Page ${index + 1}` }])),
    rev: 0,
    nodes: {},
    ports: {},
    edges: {},
    layout: {
      ...document.layout,
      options: { ...document.layout.options, showDocumentChrome: false },
      overrides: {},
      edgeOverrides: {},
      derived: null,
    },
  };
}
