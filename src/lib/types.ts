export type Platform = 'ios' | 'android';

export type AppConfig = {
  features: Record<string, boolean>;
  guest_browsing: { enabled: boolean; free_plays_before_signup: number };
  top_up: { url: string; link_enabled: Record<Platform, boolean> };
  minimum_version: Record<Platform, string>;
  [key: string]: unknown;
};

export type Me = {
  id: number;
  name: string;
  email?: string;
  email_verified: boolean;
  credit_balance: number;
  public_id?: string | null;
  profile_photo_url?: string | null;
  badges?: { slug: string; name: string; icon_path?: string | null }[];
  roles?: string[];
  is_verified?: boolean;
  [key: string]: unknown;
};

export type Creator = {
  id: number;
  public_id?: string | null;
  name: string;
  profile_photo_url?: string | null;
  subscribers_count?: number;
};

export type CreatorProfileData = {
  id: number;
  public_id: string | null;
  name: string;
  profile_photo_url: string | null;
  cover_image_url: string | null;
  bio: string | null;
  category: string | null;
  badges: { slug: string; name: string }[];
  subscriber_count: number;
  video_count: number;
  sparks_count: number;
  is_me: boolean;
  is_subscribed: boolean;
  can_offer_consultations: boolean;
  videos: {
    id: number;
    public_id: string | null;
    title: string;
    thumbnail_url: string | null;
    thumbnail_token: string | null;
    requires_payment: boolean;
    is_unlocked: boolean;
    required_credits?: number | null;
    views: number;
    created_at?: string | null;
  }[];
  series: {
    id: number;
    title: string;
    is_premium: boolean;
    bundle_price_credits?: number | null;
    media_count: number;
    thumbnail_url?: string | null;
  }[];
};

// Only `media` items open in the app so far; the feed also sends series, polls
// and suggestions.
export type FeedItem = {
  id: number;
  type: 'media' | 'series' | 'poll' | 'suggestion';
  title: string | null;
  creator?: Creator | null;
  requires_payment?: boolean;
  thumbnail_url?: string | null;
  views?: number;
  created_at?: string | null;
};

export type FeedPage = { data: FeedItem[]; current_page: number; last_page: number };

export type MediaDetail = {
  id: number;
  title: string;
  description?: string | null;
  creator: Creator;
  requires_payment: boolean;
  // Mux serves it only with a token, paywall or not (a subscriber-only video, FEED-11).
  requires_signed_playback?: boolean;
  is_unlocked: boolean;
  viewer_is_creator: boolean;
  playback_pending: boolean;
  mux_playback_id: string | null;
  required_credits: number | null;
  // Set when the video has no price of its own and is bought with its bundle.
  series_paywall?: { id: number; title: string; bundle_price_credits: number } | null;
  views?: number;
  created_at?: string | null;
  likes_count?: number;
  is_liked?: boolean;
  is_saved?: boolean;
};

export type VideoComment = {
  id: number;
  content: string;
  created_at: string | null;
  user: ChatUser | null;
  likes_count?: number;
  liked_by_me?: boolean;
  is_liked?: boolean;
  replies_count?: number;
  replies?: VideoComment[];
};

export type RelatedVideo = {
  id: number;
  public_id?: string | null;
  title: string;
  views?: number;
  created_at?: string | null;
  thumbnail_url?: string | null;
  requires_payment?: boolean;
  is_unlocked?: boolean;
  required_credits?: number | null;
  creator?: { id: number; name: string; profile_photo_url?: string | null } | null;
};

export type SeriesEpisode = {
  id: number;
  public_id?: string | null;
  title: string;
  thumbnail_url?: string | null;
  views?: number;
  requires_payment: boolean;
  current_user_can_play: boolean;
  playback_pending: boolean;
};

export type SeriesDetail = {
  id: number;
  title: string;
  description: string | null;
  cover_url: string | null;
  is_premium: boolean;
  bundle_price_credits: number | null;
  is_unlocked: boolean;
  can_be_unlocked: boolean;
  viewer_is_creator: boolean;
  creator: Creator | null;
  media: SeriesEpisode[];
};

export type Spark = {
  id: number;
  caption: string | null;
  mux_playback_id: string | null;
  thumbnail_url: string | null;
  creator?: { id: number; name: string; profile_photo_url?: string | null } | null;
  view_count?: number;
  like_count?: number;
  dislike_count?: number;
  comment_count?: number;
  share_count?: number;
  save_count?: number;
  is_liked?: boolean;
  is_disliked?: boolean;
  is_saved?: boolean;
};

export type SparksPage = { data: Spark[]; next_cursor: string | null };

export type ChatUser = { id: number; name: string; profile_photo_url?: string | null };

export type ConversationSummary = {
  id: number;
  other_user: ChatUser | null;
  last_message: { body: string; is_mine: boolean; attachment_type: string | null } | null;
  unread_count: number;
  last_message_at: string | null;
};

export type ChatMessage = {
  id: number;
  body: string;
  is_mine: boolean;
  created_at: string | null;
  attachment_type: string | null;
  attachment_name?: string | null;
  attachment_duration?: number | null;
  // Signed and short-lived; GET /api/v1/messages/{id}/link issues a new one.
  attachment_url?: string | null;
  edited?: boolean;
  reactions?: { emoji: string; count: number; mine: boolean }[];
  reply_to: { id: number; body: string; user_name: string | null } | null;
  user: ChatUser | null;
};

export type ConversationPage = {
  data: { id: number; other_user: ChatUser | null };
  messages: ChatMessage[];
  meta: { current_page: number; last_page: number };
};

export type AppNotification = {
  id: string;
  type: string | null;
  message: string;
  url: string | null;
  // The app screen to open; null when the app has none for it yet.
  target: { screen: string; id: string | null } | null;
  image_url: string | null;
  read: boolean;
  created_at: string | null;
};

export type NotificationFeed = {
  data: AppNotification[];
  meta: { current_page: number; last_page: number; unread_count: number };
};

export type SearchCreator = {
  id: number;
  public_id: string | null;
  name: string;
  profile_photo_url: string | null;
  bio_excerpt: string | null;
};

export type SearchVideo = {
  id: number;
  public_id: string | null;
  title: string;
  creator_name: string | null;
  thumbnail_url: string | null;
  requires_payment: boolean;
};

export type SearchResponse = { data: { creators: SearchCreator[]; videos: SearchVideo[] } };

export type IssuedToken = {
  token: string;
  token_type?: string;
  expires_at: string;
};

export type LoginResponse = IssuedToken | { two_factor: true; challenge_id: string };

export type LibraryAsset = {
  id: string;
  kind: 'pdf' | 'audio' | string;
  filename: string | null;
  size_bytes: number | null;
  // An in-app reader exists for PDFs only; audio is download-only, as on the web.
  readable: boolean;
  downloadable: boolean;
};

export type LibraryOrder = {
  id: string;
  status: string;
  credits_spent: number;
  created_at: string | null;
  seller: { id: number; name: string } | null;
  product: { id: string; title: string; type: string; cover_image_url: string | null } | null;
  assets: LibraryAsset[];
};

export type CircleSummary = {
  id: number;
  public_id?: string | null;
  title: string;
  description?: string | null;
  cover_image_url?: string | null;
  is_free: boolean;
  monthly_price_credits: number | null;
  member_count?: number;
  creator?: Creator | null;
};

/** A circle as its creator manages it (GET /api/v1/circles?user_id=me). */
export type HostedCircle = CircleSummary & { max_members: number | null };

/** A series as its creator manages it (GET /api/v1/series and /series/{id}). */
export type HostedSeries = {
  id: number;
  title: string;
  description: string | null;
  is_premium: boolean;
  bundle_price_credits: number | null;
  cover_url: string | null;
  media_count?: number;
  media?: { id: number; title: string | null }[];
};

/** GET /api/v1/creator/earnings: the web's shared creatorEarnings. */
export type CreatorEarnings = {
  credit_value_lsl: number;
  platform_fee_percentage: number;
  sale_fees: Record<string, number>;
};

export type CircleMembershipInfo = {
  id: number;
  status: 'active' | 'paused' | 'cancelled' | string;
  renews_at: string | null;
};

export type MyCircle = CircleMembershipInfo & { circle: CircleSummary };

export type CircleDetail = {
  circle: CircleSummary;
  membership: CircleMembershipInfo | null;
  is_member: boolean;
  is_creator: boolean;
};

export type CircleSession = {
  id: number;
  title: string;
  scheduled_for: string;
  duration_minutes: number;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled' | string;
};

export type ShopProduct = {
  id: number;
  title: string;
  description?: string | null;
  type: 'physical' | 'digital';
  price_credits: number;
  inventory_count: number | null;
  cover_image_url: string | null;
  images?: { id: number; url: string | null }[];
  reviews_count?: number;
  reviews_avg_rating?: number | string | null;
  creator?: { id: number; name: string; profile_photo_url?: string | null } | null;
};

export type ShippingAddress = {
  recipient_name: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postal_code: string | null;
  country: string;
  phone: string | null;
};

export type SavedAddress = ShippingAddress & { id: number; is_default: boolean };

export type ShopOrder = {
  id: number;
  status: string;
  quantity: number;
  credits_spent: number;
  created_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  funds_released_at: string | null;
  disputed_at: string | null;
  refunded_at: string | null;
  product: { id: number; title: string; type: string; cover_image_url: string | null } | null;
};

// The seller's side of their shop (GET /api/v1/shop/manage).
export type ManagedProduct = {
  id: number;
  title: string;
  type: 'physical' | 'digital';
  price_credits: number;
  inventory_count: number | null;
  is_active: boolean;
  sales_count: number;
  cover_image_url: string | null;
  // What the editor needs, sent with the seller's own list.
  short_description?: string | null;
  description?: string | null;
  allow_download?: boolean;
  video_url?: string | null;
  images?: { id: number; url: string | null }[];
  assets?: ProductAsset[];
};

export type ProductAsset = { id: number | string; kind: string; original_filename: string | null };

export type ShopEarnings = { credit_value_lsl: number; platform_fee_percentage: number };

/** GET /api/v1/creator/upload-options: what the upload form needs up front. */
export type UploadOptions = {
  price: { min: number; max: number };
  earnings: ShopEarnings;
  spark_max_seconds: number;
  series: { id: number; title: string; media_count?: number }[];
};

export type SellerOrder = {
  id: number;
  public_id: string | null;
  quantity: number;
  credits_spent: number;
  status: string;
  created_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  funds_released_at: string | null;
  disputed_at: string | null;
  refund_reason: string | null;
  refunded_at: string | null;
  product: { id: number; title: string; type: string } | null;
  // Email and phone are only sent for physical orders, where the seller ships.
  buyer: { id?: number; name?: string; email?: string; phone?: string };
  shipping_address: ShippingAddress | null;
};

export type SellerShop = { products: ManagedProduct[]; orders: SellerOrder[]; earnings?: ShopEarnings };

export type CreditTransaction = {
  id: number;
  amount: number;
  type: string;
  description: string | null;
  created_at: string | null;
  media: { id: number; title: string } | null;
};

export type CreditPackage = { id: number; credits?: number; amount?: number; price: number; label?: string };

export type UnlockedItem = {
  id: number;
  created_at: string | null;
  media: {
    id: number;
    public_id: string | null;
    title: string;
    mux_playback_id: string | null;
    thumbnail_url: string | null;
    thumbnail_token: string | null;
  } | null;
};

export type SupportTicket = {
  public_id: string;
  type: string;
  status: string;
  priority?: string;
  reason: string;
  created_at: string | null;
  updated_at?: string | null;
  messages: { id: number; body: string; author: string; created_at: string | null }[];
};

export type BadgeRules = { mode: 'all' | 'any'; rules: string[] };

export type BadgeExplainer = {
  slug: string;
  name: string;
  description: string | null;
  manual_award: boolean;
  award: BadgeRules;
  revoke: BadgeRules;
};

export type CreatorDashboard = {
  stats: {
    earnings: number;
    earningsThisMonth: number;
    followers: number;
    payingSubscribers: number;
    circleMembers: number;
    totalViews: number;
    recentViews: number;
    uniqueViewers: number;
    averageWatchPercentage: number;
    watchTimeHours: number;
    availableBalance: number;
    heldBalance: number;
    payoutThreshold: number;
    recentWindowDays: number;
  };
  earningsBySource: { key: string; label: string; amount: number; share: number }[];
  monthlyEarningsChart: { labels: string[]; data: number[] };
  needsAttention: { ordersAwaitingFulfilment: number; upcomingConsultations: number; payoutsInFlight: number };
  upcomingBookings: {
    id: number;
    fan: string | null;
    title: string | null;
    scheduled_for: string | null;
    duration_minutes: number | null;
  }[];
  topMedia: {
    id: number;
    public_id: string | null;
    title: string;
    views: number;
    thumbnail_url: string | null;
    is_premium?: boolean;
  }[];
  payouts: { id: number; amount: number; status: string; processed_at: string | null }[];
  /** Only methods that can receive a payout. */
  paymentMethods?: PayoutMethod[];
  isVerified?: boolean;
};

export type PayoutMethod = { id: number; name: string; type: string; default: boolean };

/**
 * GET /api/v1/payment-methods. `details` holds only what a person needs to
 * recognise the method; payment tokens never leave the server (PAYOUT-24).
 */
export type PaymentMethod = {
  id: number;
  name: string;
  type: 'mpesa' | 'cpay' | 'card' | string;
  is_default: boolean;
  has_mandate: boolean;
  can_receive_payouts: boolean;
  details: {
    name?: string;
    mpesa_number?: string;
    payout_rail?: string;
    wallet_number?: string;
    destination_operator?: string;
    last4?: string;
    brand?: string;
  };
};

/** A service on the creator's own consultation menu (GET /api/v1/consultations/services). */
export type ConsultationService = {
  id: number;
  public_id: string;
  title: string;
  description: string | null;
  mode: 'online' | 'in_person';
  duration_minutes: number;
  price_credits: number;
  // Each service's own hours (FEATURE_PLAN §6, revised 2026-12-04).
  availability?: AvailabilityBlock[];
};

export type ConsultationMenu = {
  services: ConsultationService[];
  limits: {
    price_min: number;
    price_max: number;
    duration_min: number;
    duration_max: number;
    duration_step: number;
    max_services: number;
    in_person_enabled: boolean;
    // How far ahead a date in a service's hours may be.
    max_advance_days?: number;
  };
  earnings: ShopEarnings;
};

export type ConsultationVenue = { area_label: string; address: string; directions: string | null };

/** One block of a service's hours: a date and times, optionally every week. */
export type AvailabilityBlock = {
  id: number;
  date: string;
  day_of_week: number;
  repeats_weekly: boolean;
  start_time: string;
  end_time: string;
  timezone: string;
};

/** GET /api/v1/kyc: the creator's own verification, never the documents. */
export type KycStatus = {
  is_verified: boolean;
  document_types: string[];
  submission: { status: 'pending' | 'approved' | 'rejected'; rejection_reason: string | null } | null;
};
