import ServiceDiagnostics from '@/components/ServiceDiagnostics';

export default function SystemHealthScreen({ onBack }: { onBack: () => void }) {
  return <ServiceDiagnostics view="system" onBack={onBack} />;
}
