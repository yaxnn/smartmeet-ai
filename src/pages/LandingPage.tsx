import { AmbientBackdrop } from '@/components/common/AmbientBackdrop';
import { FeaturesSection } from '@/components/landing/FeaturesSection';
import { FooterSection } from '@/components/landing/FooterSection';
import { HeroSection } from '@/components/landing/HeroSection';
import { LandingNavbar } from '@/components/landing/LandingNavbar';
import { ProductIntroSection } from '@/components/landing/ProductIntroSection';
import type { AppRoute } from '@/types/meeting';

interface LandingPageProps {
  isAuthenticated: boolean;
  onNavigate: (route: AppRoute) => void;
  onOpenUpload: () => void;
}

export function LandingPage({
  isAuthenticated,
  onNavigate,
  onOpenUpload,
}: LandingPageProps) {
  return (
    <div className="relative min-h-screen">
      <AmbientBackdrop variant="hero" />
      <LandingNavbar
        isAuthenticated={isAuthenticated}
        onNavigate={onNavigate}
        onOpenUpload={onOpenUpload}
      />
      <main>
        <HeroSection onNavigate={onNavigate} onOpenUpload={onOpenUpload} />
        <ProductIntroSection />
        <FeaturesSection onNavigate={onNavigate} />
      </main>
      <FooterSection onNavigate={onNavigate} />
    </div>
  );
}
