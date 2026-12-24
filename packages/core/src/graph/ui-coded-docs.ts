import type { GraphDocsCode, GraphDocsKind, GraphNode } from 'dmg-core/graph';
import type { UiCode } from './ui-code';

/**
 * Объявление вида ядра UI со своим файлом и путями к коду; раздел добавляют
 * наследники. Какие слоты у вида — решает `UiCode`.
 */
export class UiCodedDocs implements GraphDocsKind {
  constructor(
    readonly kind: string,
    private readonly codes: UiCode,
  ) {}

  code(node: GraphNode, lookup: GraphDocsCode): readonly string[] | undefined {
    return this.codes.of(node, lookup);
  }
}
