import {
  LuActivity,
  LuCable,
  LuChartNoAxesColumnIncreasing,
  LuChevronDown,
  LuChevronRight,
  LuCircle,
  LuCircleCheck,
  LuHouse,
  LuLayers,
  LuLayoutDashboard,
  LuLogOut,
  LuPlus,
  LuSearch,
  LuShield,
  LuSparkles,
  LuTriangleAlert,
  LuUsers,
  LuWorkflow,
} from 'react-icons/lu';

const icons = {
  dashboard: LuLayoutDashboard,
  migrations: LuLayers,
  approvals: LuCircleCheck,
  overview: LuHouse,
  cdc: LuActivity,
  connections: LuCable,
  connectors: LuWorkflow,
  rules: LuChartNoAxesColumnIncreasing,
  health: LuActivity,
  audit: LuChartNoAxesColumnIncreasing,
  sparkles: LuSparkles,
  users: LuUsers,
  policies: LuShield,
  search: LuSearch,
  plus: LuPlus,
  'chevron-right': LuChevronRight,
  'chevron-down': LuChevronDown,
  alert: LuTriangleAlert,
  logout: LuLogOut,
};

export function Icon({ name, size = 16, className = '' }) {
  const IconComponent = icons[name] || LuCircle;

  return <IconComponent size={size} className={className} aria-hidden="true" focusable="false" />;
}
