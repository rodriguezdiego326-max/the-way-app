import ServiceDiagnostics from '@/components/ServiceDiagnostics';

export default function ProductionStatusScreen({ onBack }: { onBack: () => void }) {
  return <ServiceDiagnostics view="intelligence" onBack={onBack} />;
}
