// Tags for the Guard's vocabulary. Their words come only from guard/labels.ts.

import { Box, Cloud, Eye, Lock, LoaderCircle, PencilLine, Plus, Aperture, PenTool } from 'lucide-react';
import type { ChangeState, Level, OutputLabel, ProjectSetting, RoleId, SourceClass } from '../guard/types';
import {
  changeStateLabels,
  levelLabels,
  outputLabels,
  roleLabels,
  settingLabels,
  sourceClassLabels,
} from '../guard/labels';
import { Tag, type TagProps } from './Tag';

export function SettingTag({ setting }: { setting: ProjectSetting }) {
  return (
    <Tag icon={setting === 'nda' ? Lock : Cloud} data-setting={setting}>
      {settingLabels[setting]}
    </Tag>
  );
}

const levelIcons = { look: Eye, add: Plus, change: PencilLine };

export function LevelTag({ level }: { level: Level }) {
  return (
    <Tag icon={levelIcons[level]} data-level={level}>
      {levelLabels[level]}
    </Tag>
  );
}

export function RoleTag({ role }: { role: RoleId }) {
  return <Tag data-role={role}>{roleLabels[role]}</Tag>;
}

const outputIcons = { 'scene-edit': Box, finish: Aperture, concept: PenTool };

export function OutputLabelTag({ label }: { label: OutputLabel }) {
  return (
    <Tag icon={outputIcons[label]} data-output={label}>
      {outputLabels[label]}
    </Tag>
  );
}

export function SourceClassTag({ sourceClass }: { sourceClass: SourceClass }) {
  return <Tag data-source-class={sourceClass}>{sourceClassLabels[sourceClass]}</Tag>;
}

const stateTones: Record<ChangeState, TagProps['tone']> = {
  'awaiting-approval': 'warning',
  applying: 'neutral',
  'awaiting-verdict': 'warning',
  kept: 'ok',
  reversed: 'neutral',
  rejected: 'neutral',
};

export function ChangeStateTag({ state }: { state: ChangeState }) {
  return (
    <Tag
      tone={stateTones[state]}
      data-change-state={state}
      icon={state === 'applying' ? <LoaderCircle size={12} strokeWidth={2} className="spin" aria-hidden /> : undefined}
    >
      {changeStateLabels[state]}
    </Tag>
  );
}
