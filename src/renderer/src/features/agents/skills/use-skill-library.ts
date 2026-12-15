import { useEffect } from 'react';
import type { Skill } from '@/domain';
import { useSkillsStore } from '../store/skills-store';

/** The skill library (served + this session's edits); loads it on first use. */
export function useSkillLibrary(): { ready: boolean; unavailable: boolean; skills: Skill[] } {
  const status = useSkillsStore((state) => state.status);
  const skills = useSkillsStore((state) => state.skills);
  const load = useSkillsStore((state) => state.load);
  useEffect(() => {
    void load();
  }, [load]);
  return { ready: status === 'ready', unavailable: status === 'unavailable', skills };
}
