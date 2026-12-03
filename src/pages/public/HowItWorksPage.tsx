import { useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Bookmark,
  Camera,
  CheckCircle2,
  Coins,
  Heart,
  MapPin,
  MessageCircle,
  MessageSquare,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Store,
} from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import {
  HALF_TRILLION_RATE_NGN,
  LIVE_RATE_NGN_PER_TRILLION,
} from '@/features/marketplace/services/moneyPackService';
import { cn } from '@/lib/utilities/cn';
import { ROUTES } from '@/routes/paths';

type GuideRole = 'seller' | 'buyer' | 'admin';

const SAMPLE_PRODUCTS = {
  car: {
    category: 'Cars & Automobiles',
    title: '2021 Mercedes-Benz GLE 450 (Foreign Used)',
    price: '₦68,000,000',
    location: 'Lekki Phase 1, Lagos • Physical Showroom',
    vendor: 'Soft Autos & Luxury',
    note: 'Walk-in inspection available daily 9 AM – 6 PM or chat inside VATAR.',
  },
  fashion: {
    category: 'Clothes, Shoes & Fashion',
    title: 'Luxury Two-Piece Senator & Footwear Set',
    price: '₦75,000',
    location: 'Wuse 2, Abuja • Nationwide Delivery',
    vendor: 'Vatar Drip House',
    note: 'All sizes available — 24h dispatch nationwide.',
  },
  digital: {
    category: 'Digital Products & Guides',
    title: 'How to Build & Monetize Digital Skills Blueprint',
    price: '₦15,000',
    location: 'Online / Instant Digital Delivery',
    vendor: 'Soft Digital Academy',
    note: 'Instant access delivered right inside your order chat.',
  },
} as const;

export function HowItWorksPage() {
  const [activeRole, setActiveRole] = useState<GuideRole>('seller');
  const [sampleKey, setSampleKey] = useState<keyof typeof SAMPLE_PRODUCTS>('car');
  const sample = SAMPLE_PRODUCTS[sampleKey];

  return (
    <div className="bg-brand-black text-brand-white">
      {/* Masthead */}
      <section className="border-b hairline-border bg-brand-obsidian py-10 sm:py-14">
        <PageContainer>
          <p className="heading-eyebrow">Visual Walkthrough &amp; User Guide</p>
          <h1 className="heading-display mt-2 text-3xl text-brand-white sm:text-5xl">
            How VATAR Marketplace Works
          </h1>
          <p className="mt-3 max-w-2xl font-body text-sm leading-relaxed text-brand-muted">
            Everything you need to know about buying &amp; selling real-life items (cars,
            clothes, gadgets), digital products, and LagosLife currency — with photos, store
            locations, likes, comments, cart, and live vendor chat.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button to={ROUTES.marketplace} variant="primary" size="md">
              <Store className="h-4 w-4" />
              Open Public Marketplace
            </Button>
            <Button to={ROUTES.dashboardMarketplace} variant="secondary" size="md">
              <Coins className="h-4 w-4 text-brand-gold" />
              Official Currency Store
            </Button>
          </div>
        </PageContainer>
      </section>

      <PageContainer className="space-y-12 py-10 sm:py-14">
        {/* 1. THE 3 SPACES EXPLAINED VISUALLY */}
        <section className="space-y-4">
          <p className="heading-eyebrow">01 &bull; Platform Architecture</p>
          <h2 className="heading-section text-2xl text-brand-white">
            Two Clean Storefronts + Dedicated Vendor Pages
          </h2>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="border border-brand-gold/50 bg-brand-charcoal/70 p-5">
              <div className="flex items-center justify-between">
                <Coins className="h-5 w-5 text-brand-gold" />
                <span className="border border-brand-gold/40 bg-brand-black px-2 py-0.5 font-mono text-[10px] text-brand-gold">
                  /dashboard/marketplace
                </span>
              </div>
              <h3 className="heading-section mt-3 text-lg text-brand-white">
                1. Soft&apos;s Official Currency Store
              </h3>
              <p className="mt-1.5 font-body text-xs leading-relaxed text-brand-muted">
                100% dedicated to Official LagosLife Currency (500B = ₦
                {HALF_TRILLION_RATE_NGN.toLocaleString()} min, ₦
                {LIVE_RATE_NGN_PER_TRILLION.toLocaleString()} / 1T) and VIP Discount
                Memberships (Gold 5% up to Elite 20% off).
              </p>
            </div>

            <div className="border border-emerald-500/45 bg-brand-charcoal/70 p-5">
              <div className="flex items-center justify-between">
                <Store className="h-5 w-5 text-emerald-400" />
                <span className="border border-emerald-500/40 bg-brand-black px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                  /marketplace (Public!)
                </span>
              </div>
              <h3 className="heading-section mt-3 text-lg text-brand-white">
                2. Public Real-Life &amp; Digital Market
              </h3>
              <p className="mt-1.5 font-body text-xs leading-relaxed text-brand-muted">
                Visible to everyone without logging in! Sell Cars, Clothes, Gadgets, Real
                Estate, Digital Courses/Guides, Services &amp; Funds with shareable social
                links.
              </p>
            </div>

            <div className="border hairline-border bg-brand-charcoal/70 p-5">
              <div className="flex items-center justify-between">
                <MessageSquare className="h-5 w-5 text-brand-gold" />
                <span className="border hairline-border bg-brand-black px-2 py-0.5 font-mono text-[10px] text-brand-cream">
                  /dashboard/vendors
                </span>
              </div>
              <h3 className="heading-section mt-3 text-lg text-brand-white">
                3. Vendor Storefronts &amp; Live Chat
              </h3>
              <p className="mt-1.5 font-body text-xs leading-relaxed text-brand-muted">
                Every vendor gets their own custom page with store address/city, Verified
                badge, and live real-time In-Site Chat whenever a buyer places an order.
              </p>
            </div>
          </div>
        </section>

        {/* 2. INTERACTIVE ROLE SWITCHER WALKTHROUGH */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="heading-eyebrow">02 &bull; Step-by-Step Visual Flow</p>
              <h2 className="heading-section mt-1 text-2xl text-brand-white">
                Choose a Role to See Exactly How It Works
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['seller', 'How to Upload & Sell'],
                  ['buyer', 'How Buyers Shop & Chat'],
                  ['admin', 'How Admin (Soft) Controls It'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveRole(key)}
                  className={cn(
                    'cursor-pointer border px-4 py-2 font-heading text-xs tracking-[0.15em] uppercase',
                    activeRole === key
                      ? 'border-brand-gold bg-brand-gold font-semibold text-brand-black'
                      : 'hairline-border bg-brand-charcoal text-brand-cream hover:border-brand-gold',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {activeRole === 'seller' && (
            <div className="grid gap-6 lg:grid-cols-12">
              {/* 4 Visual Upload Steps */}
              <div className="space-y-3 lg:col-span-7">
                <div className="border hairline-border bg-brand-charcoal/65 p-4">
                  <span className="font-mono text-xs text-brand-gold">STEP 1</span>
                  <h3 className="mt-1 font-heading text-base text-brand-white">
                    Open Marketplace or Vendors &rarr; Tap &ldquo;Sell a Product&rdquo;
                  </h3>
                  <p className="mt-1 font-body text-xs text-brand-muted">
                    Optionally click <strong>Create Vendor Page</strong> on{' '}
                    <code>/dashboard/vendors</code> first so your products link to your own
                    branded store URL and physical shop address.
                  </p>
                </div>

                <div className="border hairline-border bg-brand-charcoal/65 p-4">
                  <span className="font-mono text-xs text-brand-gold">STEP 2</span>
                  <h3 className="mt-1 font-heading text-base text-brand-white">
                    Choose Category &amp; Upload Up to 4 Product Photos
                  </h3>
                  <p className="mt-1 font-body text-xs text-brand-muted">
                    Pick <strong>Digital Products &amp; Guides</strong>,{' '}
                    <strong>Digital Services</strong>, <strong>Cars &amp; Automobiles</strong>,{' '}
                    <strong>Clothes &amp; Fashion</strong>, <strong>Phones &amp; Gadgets</strong>
                    , or <strong>LagosLife Funds</strong>. Select up to 4 photos straight from
                    your phone gallery (automatically compressed for fast loading).
                  </p>
                </div>

                <div className="border hairline-border bg-brand-charcoal/65 p-4">
                  <span className="font-mono text-xs text-brand-gold">STEP 3</span>
                  <h3 className="mt-1 font-heading text-base text-brand-white">
                    Add Real-Money Price Tag + Physical / Online Store Location
                  </h3>
                  <p className="mt-1 font-body text-xs text-brand-muted">
                    Enter your price in <strong>₦ NGN</strong> or <strong>$ USD</strong> and
                    type your store location (e.g. <em>Lekki Phase 1, Lagos</em>,{' '}
                    <em>Wuse 2, Abuja</em>, or <em>Online / Instant Digital</em>).
                  </p>
                </div>

                <div className="border border-brand-gold/45 bg-brand-gold/10 p-4">
                  <span className="font-mono text-xs text-brand-gold">STEP 4</span>
                  <h3 className="mt-1 font-heading text-base text-brand-white">
                    Publish &amp; Share Your Direct Link Anywhere!
                  </h3>
                  <p className="mt-1 font-body text-xs text-brand-cream/90">
                    Admin&apos;s own uploads go live <strong>immediately</strong>; community
                    vendor uploads go live as soon as Admin clicks <strong>Approve</strong>. Tap{' '}
                    <strong>Share</strong> on your card to post straight to WhatsApp, X,
                    Telegram, Facebook, or Instagram!
                  </p>
                </div>
              </div>

              {/* Interactive Live Card Mockup */}
              <div className="space-y-3 lg:col-span-5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-heading text-[10px] tracking-[0.14em] text-brand-muted uppercase">
                    Preview Example:
                  </span>
                  {(
                    [
                      ['car', 'Car Listing'],
                      ['fashion', 'Fashion Store'],
                      ['digital', 'Digital Course'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setSampleKey(k)}
                      className={cn(
                        'cursor-pointer border px-2.5 py-1 font-mono text-xs',
                        sampleKey === k
                          ? 'border-brand-gold bg-brand-gold font-semibold text-brand-black'
                          : 'hairline-border bg-brand-charcoal text-brand-cream',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="border border-brand-gold/55 bg-brand-charcoal">
                  <div className="relative flex aspect-[16/9] flex-col items-center justify-center border-b hairline-border bg-brand-obsidian p-4">
                    <span className="absolute top-3 left-3 border border-brand-gold/50 bg-brand-black px-2 py-0.5 font-heading text-[9px] tracking-[0.15em] text-brand-gold uppercase">
                      {sample.category}
                    </span>
                    <span className="absolute top-3 right-3 border hairline-border bg-brand-black p-1.5 text-brand-gold">
                      <Bookmark className="h-3.5 w-3.5" />
                    </span>
                    <Camera className="h-8 w-8 text-brand-gold/70" />
                    <span className="mt-1.5 font-mono text-[11px] text-brand-muted">
                      1/4 Uploaded Product Photos
                    </span>
                  </div>

                  <div className="p-5">
                    <div className="flex items-center gap-1.5 text-xs text-brand-gold">
                      <span className="font-heading tracking-[0.1em]">{sample.vendor}</span>
                      <BadgeCheck className="h-3.5 w-3.5 text-emerald-400" />
                    </div>
                    <h4 className="heading-section mt-1.5 text-lg text-brand-white">
                      {sample.title}
                    </h4>
                    <p className="mt-1 font-heading text-2xl font-semibold text-brand-gold">
                      {sample.price}
                    </p>
                    <p className="mt-1.5 flex items-center gap-1 text-xs text-brand-cream">
                      <MapPin className="h-3.5 w-3.5 text-brand-gold" />
                      {sample.location}
                    </p>
                    <p className="mt-2 text-xs text-brand-muted">{sample.note}</p>

                    <div className="mt-4 flex items-center justify-between border-t hairline-border pt-3 text-xs text-brand-muted">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1 text-rose-400">
                          <Heart className="h-3.5 w-3.5 fill-current" /> 32
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle className="h-3.5 w-3.5" /> 9
                        </span>
                        <span className="inline-flex items-center gap-1 text-brand-gold">
                          <ShoppingCart className="h-3.5 w-3.5" /> Cart
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-brand-gold">
                        <Share2 className="h-3.5 w-3.5" /> Share
                      </span>
                    </div>

                    <Button
                      to={ROUTES.marketplace}
                      variant="primary"
                      size="sm"
                      className="mt-3 w-full"
                    >
                      Order &amp; Chat Vendor
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeRole === 'buyer' && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="border hairline-border bg-brand-charcoal/65 p-5">
                <Share2 className="h-5 w-5 text-brand-gold" />
                <h3 className="heading-section mt-3 text-lg text-brand-white">
                  1. Open Any Shared Link
                </h3>
                <p className="mt-1.5 font-body text-xs text-brand-muted">
                  Visitors clicking links from WhatsApp, TikTok, IG, or X see all product
                  photos, prices, store locations, public comments, and 5-star reviews
                  without needing to log in first.
                </p>
              </div>
              <div className="border hairline-border bg-brand-charcoal/65 p-5">
                <Heart className="h-5 w-5 text-rose-400" />
                <h3 className="heading-section mt-3 text-lg text-brand-white">
                  2. Like, Comment &amp; Cart
                </h3>
                <p className="mt-1.5 font-body text-xs text-brand-muted">
                  Like products, ask questions in the public comment section, bookmark items
                  to <strong>Saved Favorites</strong>, or add multiple products to your{' '}
                  <strong>Shopping Cart</strong>.
                </p>
              </div>
              <div className="border hairline-border bg-brand-charcoal/65 p-5">
                <MessageSquare className="h-5 w-5 text-brand-gold" />
                <h3 className="heading-section mt-3 text-lg text-brand-white">
                  3. Order &amp; Live Chat
                </h3>
                <p className="mt-1.5 font-body text-xs text-brand-muted">
                  Tap <strong>Order &amp; Chat Vendor</strong> to open a live real-time chat
                  room inside VATAR directly with the seller to arrange payment, inspection,
                  or digital delivery.
                </p>
              </div>
              <div className="border hairline-border bg-brand-charcoal/65 p-5">
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                <h3 className="heading-section mt-3 text-lg text-brand-white">
                  4. Confirm &amp; Receipt
                </h3>
                <p className="mt-1.5 font-body text-xs text-brand-muted">
                  Once you receive your item or digital product, confirm receipt in{' '}
                  <code>My Orders</code> and save your official downloadable PNG receipt.
                </p>
              </div>
            </div>
          )}

          {activeRole === 'admin' && (
            <div className="grid gap-4 md:grid-cols-3">
              <div className="border border-brand-gold/45 bg-brand-charcoal/70 p-5">
                <ShieldCheck className="h-5 w-5 text-brand-gold" />
                <h3 className="heading-section mt-3 text-lg text-brand-white">
                  1. Instant Publishing for Soft
                </h3>
                <p className="mt-1.5 font-body text-xs text-brand-muted">
                  Whenever Soft uploads a digital product, car, fashion item, or service, the
                  system recognizes his Admin account and publishes it live onto{' '}
                  <code>/marketplace</code> immediately.
                </p>
              </div>
              <div className="border hairline-border bg-brand-charcoal/70 p-5">
                <BadgeCheck className="h-5 w-5 text-emerald-400" />
                <h3 className="heading-section mt-3 text-lg text-brand-white">
                  2. Vendor &amp; Product Moderation
                </h3>
                <p className="mt-1.5 font-body text-xs text-brand-muted">
                  In <code>/admin/marketplace</code>, preview uploaded photos &amp; store
                  locations, Approve/Remove member listings in 1 click, and award{' '}
                  <strong>Verified Vendor</strong> badges.
                </p>
              </div>
              <div className="border hairline-border bg-brand-charcoal/70 p-5">
                <MessageSquare className="h-5 w-5 text-brand-gold" />
                <h3 className="heading-section mt-3 text-lg text-brand-white">
                  3. Live Users &amp; Order Chat Oversight
                </h3>
                <p className="mt-1.5 font-body text-xs text-brand-muted">
                  See who is online right now on <code>/admin</code>, track every currency &amp;
                  vendor transaction in one feed, and join any Buyer-Vendor order chat with an{' '}
                  <code>ADMIN</code> badge if needed.
                </p>
              </div>
            </div>
          )}
        </section>
      </PageContainer>
    </div>
  );
}
