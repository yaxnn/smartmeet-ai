import type { Meeting } from '@/types/meeting';

export interface ExportMeetingMarkdownOptions {
  includeTranscript?: boolean;
}

/**
 * Safely escape Markdown syntax in untrusted meeting content while keeping
 * readability intact in standard Markdown viewers.
 */
export function escapeMarkdownInline(raw: string): string {
  return (raw ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/([`*_[\]<>])/g, '\\$1')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

/**
 * Escape multi-line Markdown paragraphs, neutralizing line-leading headings or blockquotes
 * while preserving line breaks.
 */
export function escapeMarkdownBlock(raw: string): string {
  return (raw ?? '')
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/\\/g, '\\\\')
        .replace(/([`*_[\]<>])/g, '\\$1')
        .replace(/^(\s*)(#{1,6}\s|>)/, '$1\\$2')
        .trimEnd()
    )
    .join('\n')
    .trim();
}

export function buildMeetingExportFileName(
  title: string,
  includeTranscript: boolean
): string {
  const slug = (title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  const base = slug || 'smartmeet-meeting';
  return includeTranscript ? `${base}-full-report.md` : `${base}-brief.md`;
}

export function formatMeetingAsMarkdown(
  meeting: Meeting,
  options: ExportMeetingMarkdownOptions = {}
): string {
  const includeTranscript = Boolean(options.includeTranscript);
  const lines: string[] = [];

  lines.push(`# ${escapeMarkdownInline(meeting.title || 'Untitled Meeting')}`);
  lines.push('');
  lines.push('## Meeting Details');
  lines.push(
    `- **Date & Time:** ${escapeMarkdownInline(meeting.dateLabel)} · ${escapeMarkdownInline(meeting.timeRange)}`
  );
  lines.push(`- **Category:** ${escapeMarkdownInline(meeting.category)}`);
  lines.push(`- **Status:** ${escapeMarkdownInline(meeting.status)}`);
  lines.push(`- **Duration:** ${escapeMarkdownInline(meeting.duration)}`);

  const participantList =
    meeting.participants.length > 0
      ? meeting.participants
          .map((p) => {
            const name = escapeMarkdownInline(p.name);
            const role = p.role ? ` (${escapeMarkdownInline(p.role)})` : '';
            return `${name}${role}`;
          })
          .join(', ')
      : 'None recorded';
  lines.push(`- **Participants:** ${participantList}`);
  lines.push('');

  lines.push('## Meeting Notes');
  lines.push(
    meeting.notes?.trim()
      ? escapeMarkdownBlock(meeting.notes)
      : '_No notes recorded._'
  );
  lines.push('');

  lines.push('## Executive Summary');
  lines.push(
    meeting.summaryPreview?.trim()
      ? escapeMarkdownBlock(meeting.summaryPreview)
      : '_No executive summary available yet._'
  );
  lines.push('');

  lines.push('## Key Discussion Points');
  if (meeting.executiveSummary.length > 0) {
    for (const point of meeting.executiveSummary) {
      if (point.trim()) {
        lines.push(`- ${escapeMarkdownInline(point)}`);
      }
    }
  } else {
    lines.push('_No discussion points recorded._');
  }
  lines.push('');

  lines.push('## Key Decisions');
  if (meeting.keyDecisions.length > 0) {
    for (const decision of meeting.keyDecisions) {
      if (decision.trim()) {
        lines.push(`- ${escapeMarkdownInline(decision)}`);
      }
    }
  } else {
    lines.push('_No confirmed key decisions recorded._');
  }
  lines.push('');

  lines.push('## Action Items');
  if (meeting.actionItems.length > 0) {
    for (const item of meeting.actionItems) {
      const box = item.completed ? '[x]' : '[ ]';
      const sourceLabel = item.source === 'ai' ? 'AI' : 'Manual';
      const task = escapeMarkdownInline(item.task);
      const owner = escapeMarkdownInline(item.owner || 'Unassigned');
      const dueDate = escapeMarkdownInline(item.dueDate || 'TBD');
      lines.push(
        `- ${box} ${task} — **Owner:** ${owner} | **Due:** ${dueDate} | **Source:** ${sourceLabel}`
      );
    }
  } else {
    lines.push('_No action items recorded._');
  }

  if (includeTranscript) {
    lines.push('');
    lines.push('## Full Transcript');
    if (meeting.transcript.length > 0) {
      for (const seg of meeting.transcript) {
        const ts = escapeMarkdownInline(seg.timestamp || '00:00');
        const speaker = escapeMarkdownInline(seg.speaker || 'Speaker');
        const text = escapeMarkdownInline(seg.text);
        if (text) {
          lines.push(`- **[${ts}] ${speaker}:** ${text}`);
        }
      }
    } else if (meeting.transcriptText?.trim()) {
      lines.push(escapeMarkdownBlock(meeting.transcriptText));
    } else {
      lines.push('_No transcript available for this meeting yet._');
    }
  }

  return `${lines.join('\n')}\n`;
}

export function downloadMeetingMarkdown(
  meeting: Meeting,
  options: ExportMeetingMarkdownOptions = {}
): string {
  const markdown = formatMeetingAsMarkdown(meeting, options);
  const fileName = buildMeetingExportFileName(
    meeting.title,
    Boolean(options.includeTranscript)
  );
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);

  return fileName;
}
