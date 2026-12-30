import { memo } from 'react';
import { hasTime, lineZh } from '../domain/material';
import { formatTime } from '../domain/text';
import type { Chunk, Line } from '../domain/types';
import { Icon, Star } from './ui';

interface Props {
  line: Line;
  current: boolean;
  showRoman: boolean;
  showZh: boolean;
  showFull: boolean;
  favs?: Set<string>;
  onSelect?: () => void;
  onChunk?: (c: Chunk, i: number) => void;
}

export function Chunks({ chunks, showRoman = true, showZh = true, favs, onChunk }: Pick<Props, 'favs' | 'onChunk'> & { chunks: Chunk[]; showRoman?: boolean; showZh?: boolean }) {
  const Tag = onChunk ? 'button' : 'span';
  return (
    <div className="chunks">
      {chunks.map((c, i) => (
        <Tag key={i} className={`chunk c${c.color}`} {...(onChunk && { onClick: () => onChunk(c, i) })}>
          <span className="thai" lang="th">{c.thai || '（泰文待補）'}{favs?.has(c.thai) && <Star on size={12} />}</span>
          {showRoman && <span className="roman">{c.roman || '拼音待補'}{c.romanNeedsReview && <span className="q" title="讀音待核對">?</span>}</span>}
          {showZh && <span className="zh">{c.zh || '中文待補'}</span>}
        </Tag>
      ))}
    </div>
  );
}

export const LyricLine = memo(function LyricLine(p: Props) {
  const { line } = p;
  return (
    <li id={`line-${line.id}`} className={p.current ? 'line current' : 'line'} aria-current={p.current || undefined}>
      <button className="line-pick" onClick={p.onSelect} aria-label={hasTime(line) ? `從 ${formatTime(line.start!)} 開始` : '設為目前這行'}>
        {hasTime(line) ? <small>{formatTime(line.start!)}</small> : <Icon name="next" size={16} />}
      </button>
      <div className="line-main" onClick={p.onSelect}>
        {line.type === 'plain' ? <p className="plain">{line.text}</p>
          : <div onClick={(e) => e.stopPropagation()}><Chunks chunks={line.chunks} showRoman={p.showRoman} showZh={p.showZh} favs={p.favs} onChunk={p.onChunk} /></div>}
        {p.showFull && line.type === 'chunks' && <p className="full">{lineZh(line)}{!line.translation && <small>（由語塊中文串接）</small>}</p>}
        {line.needsReview && <p className="warn small">{line.note || '這行待核對'}</p>}
        {!line.needsReview && line.note && <p className="muted small">{line.note}</p>}
      </div>
    </li>
  );
});
