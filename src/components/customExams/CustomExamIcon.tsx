import React from 'react';
import {
  Award,
  BookOpen,
  Briefcase,
  Calculator,
  Compass,
  Cpu,
  FileCheck,
  FlaskConical,
  GraduationCap,
  Landmark,
  Scale,
  Shield,
  Sparkles,
  Stethoscope,
} from 'lucide-react';

const ICON_COMPONENTS: Record<string, React.ComponentType<{ className?: string }>> = {
  'graduation-cap': GraduationCap,
  landmark: Landmark,
  briefcase: Briefcase,
  shield: Shield,
  stethoscope: Stethoscope,
  scale: Scale,
  'book-open': BookOpen,
  award: Award,
  calculator: Calculator,
  cpu: Cpu,
  flask: FlaskConical,
  compass: Compass,
  'file-check': FileCheck,
  sparkles: Sparkles,
};

export const CUSTOM_ICON_LABELS: Record<string, string> = {
  'graduation-cap': 'Formatura',
  landmark: 'Instituição',
  briefcase: 'Carreira',
  shield: 'Concurso',
  stethoscope: 'Saúde',
  scale: 'Direito',
  'book-open': 'Livros',
  award: 'Certificação',
  calculator: 'Exatas',
  cpu: 'Tecnologia',
  flask: 'Ciências',
  compass: 'Geral',
  'file-check': 'Prova',
  sparkles: 'Destaque',
};

export function CustomExamIcon({
  icon,
  className = 'w-4 h-4',
}: {
  icon?: string | null;
  className?: string;
}) {
  const Comp = (icon && ICON_COMPONENTS[icon]) || GraduationCap;
  return <Comp className={className} />;
}
