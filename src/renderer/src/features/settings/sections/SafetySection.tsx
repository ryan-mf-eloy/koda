import { LocalOnly } from '../components/LocalOnly';
import { BudgetsGroup } from '../safety/BudgetsGroup';
import { DecisionLogGroup } from '../safety/DecisionLogGroup';
import { HostsGroup } from '../safety/HostsGroup';
import { IntegrityGroup } from '../safety/IntegrityGroup';
import { KillSwitchGroup } from '../safety/KillSwitchGroup';
import { LimitsGroups } from '../safety/LimitsGroups';
import { RulesGroup } from '../safety/RulesGroup';
import { SandboxGroup } from '../safety/SandboxGroup';

/** Settings → Permissions & safety (L09 §9): what holds for every agent. */
export function SafetySection() {
  return (
    <>
      <KillSwitchGroup />
      <LocalOnly>
        <IntegrityGroup />
        <RulesGroup />
        <HostsGroup />
        <BudgetsGroup />
        <LimitsGroups />
        <SandboxGroup />
        <DecisionLogGroup />
      </LocalOnly>
    </>
  );
}
