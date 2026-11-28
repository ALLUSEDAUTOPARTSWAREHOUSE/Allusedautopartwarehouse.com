export const SOURCE_COLUMNS = {
  "audit_log": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_name",
      "sqlType": "TEXT"
    },
    {
      "key": "action",
      "sqlType": "TEXT"
    },
    {
      "key": "entity",
      "sqlType": "TEXT"
    },
    {
      "key": "entity_id",
      "sqlType": "TEXT"
    },
    {
      "key": "detail",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "brands": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "slug",
      "sqlType": "TEXT"
    }
  ],
  "cart_items": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "cart_id",
      "sqlType": "TEXT"
    },
    {
      "key": "product_id",
      "sqlType": "TEXT"
    },
    {
      "key": "qty",
      "sqlType": "INTEGER"
    }
  ],
  "carts": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "updated_at",
      "sqlType": "TEXT"
    }
  ],
  "categories": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "parent_id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "slug",
      "sqlType": "TEXT"
    },
    {
      "key": "description",
      "sqlType": "TEXT"
    },
    {
      "key": "sort_order",
      "sqlType": "INTEGER"
    },
    {
      "key": "is_active",
      "sqlType": "INTEGER"
    },
    {
      "key": "shipping_class",
      "sqlType": "TEXT"
    }
  ],
  "chat_conversations": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "code",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "email",
      "sqlType": "TEXT"
    },
    {
      "key": "part_needed",
      "sqlType": "TEXT"
    },
    {
      "key": "page_url",
      "sqlType": "TEXT"
    },
    {
      "key": "status",
      "sqlType": "TEXT"
    },
    {
      "key": "unread_customer",
      "sqlType": "INTEGER"
    },
    {
      "key": "unread_agent",
      "sqlType": "INTEGER"
    },
    {
      "key": "last_message_at",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "chat_messages": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "conversation_id",
      "sqlType": "TEXT"
    },
    {
      "key": "seq",
      "sqlType": "INTEGER"
    },
    {
      "key": "sender",
      "sqlType": "TEXT"
    },
    {
      "key": "body",
      "sqlType": "TEXT"
    },
    {
      "key": "telegram_message_id",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "contact_messages": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "email",
      "sqlType": "TEXT"
    },
    {
      "key": "subject",
      "sqlType": "TEXT"
    },
    {
      "key": "message",
      "sqlType": "TEXT"
    },
    {
      "key": "is_read",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    }
  ],
  "crm_sync": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "entity_type",
      "sqlType": "TEXT"
    },
    {
      "key": "entity_id",
      "sqlType": "TEXT"
    },
    {
      "key": "hubspot_object",
      "sqlType": "TEXT"
    },
    {
      "key": "hubspot_id",
      "sqlType": "TEXT"
    },
    {
      "key": "stage_key",
      "sqlType": "TEXT"
    },
    {
      "key": "dedupe_key",
      "sqlType": "TEXT"
    },
    {
      "key": "status",
      "sqlType": "TEXT"
    },
    {
      "key": "attempts",
      "sqlType": "INTEGER"
    },
    {
      "key": "last_error",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "updated_at",
      "sqlType": "TEXT"
    }
  ],
  "d1_migrations": [
    {
      "key": "id",
      "sqlType": "INTEGER"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "applied_at",
      "sqlType": "TIMESTAMP"
    }
  ],
  "inventory_history": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "product_id",
      "sqlType": "TEXT"
    },
    {
      "key": "previous_qty",
      "sqlType": "INTEGER"
    },
    {
      "key": "new_qty",
      "sqlType": "INTEGER"
    },
    {
      "key": "reason",
      "sqlType": "TEXT"
    },
    {
      "key": "note",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_name",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "login_attempts": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "kind",
      "sqlType": "TEXT"
    },
    {
      "key": "identifier_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "ip_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "succeeded",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "login_challenges": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "token_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "expires_at",
      "sqlType": "TEXT"
    },
    {
      "key": "used_at",
      "sqlType": "TEXT"
    }
  ],
  "mechanic_shops": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "street",
      "sqlType": "TEXT"
    },
    {
      "key": "city",
      "sqlType": "TEXT"
    },
    {
      "key": "state",
      "sqlType": "TEXT"
    },
    {
      "key": "zip",
      "sqlType": "TEXT"
    },
    {
      "key": "lat",
      "sqlType": "REAL"
    },
    {
      "key": "lon",
      "sqlType": "REAL"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "specialty",
      "sqlType": "TEXT"
    },
    {
      "key": "makes",
      "sqlType": "TEXT"
    },
    {
      "key": "complete",
      "sqlType": "INTEGER"
    },
    {
      "key": "imported_at",
      "sqlType": "TEXT"
    }
  ],
  "mechanic_zip_centres": [
    {
      "key": "zip",
      "sqlType": "TEXT"
    },
    {
      "key": "lat",
      "sqlType": "REAL"
    },
    {
      "key": "lon",
      "sqlType": "REAL"
    },
    {
      "key": "city",
      "sqlType": "TEXT"
    },
    {
      "key": "state",
      "sqlType": "TEXT"
    },
    {
      "key": "source",
      "sqlType": "TEXT"
    },
    {
      "key": "shop_count",
      "sqlType": "INTEGER"
    }
  ],
  "newsletter_subscribers": [
    {
      "key": "email",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "unsubscribe_token",
      "sqlType": "TEXT"
    },
    {
      "key": "unsubscribed_at",
      "sqlType": "TEXT"
    }
  ],
  "order_events": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "order_id",
      "sqlType": "TEXT"
    },
    {
      "key": "type",
      "sqlType": "TEXT"
    },
    {
      "key": "message",
      "sqlType": "TEXT"
    },
    {
      "key": "user_name",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "order_items": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "order_id",
      "sqlType": "TEXT"
    },
    {
      "key": "product_id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "sku",
      "sqlType": "TEXT"
    },
    {
      "key": "image_url",
      "sqlType": "TEXT"
    },
    {
      "key": "unit_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "qty",
      "sqlType": "INTEGER"
    },
    {
      "key": "line_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "returned_qty",
      "sqlType": "INTEGER"
    },
    {
      "key": "restocked_qty",
      "sqlType": "INTEGER"
    }
  ],
  "orders": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "order_number",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "email",
      "sqlType": "TEXT"
    },
    {
      "key": "customer_name",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "status",
      "sqlType": "TEXT"
    },
    {
      "key": "payment_status",
      "sqlType": "TEXT"
    },
    {
      "key": "payment_method",
      "sqlType": "TEXT"
    },
    {
      "key": "payment_reference",
      "sqlType": "TEXT"
    },
    {
      "key": "subtotal_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "shipping_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "tax_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "total_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "currency",
      "sqlType": "TEXT"
    },
    {
      "key": "ship_name",
      "sqlType": "TEXT"
    },
    {
      "key": "ship_line1",
      "sqlType": "TEXT"
    },
    {
      "key": "ship_line2",
      "sqlType": "TEXT"
    },
    {
      "key": "ship_city",
      "sqlType": "TEXT"
    },
    {
      "key": "ship_region",
      "sqlType": "TEXT"
    },
    {
      "key": "ship_postal",
      "sqlType": "TEXT"
    },
    {
      "key": "ship_country",
      "sqlType": "TEXT"
    },
    {
      "key": "tracking_carrier",
      "sqlType": "TEXT"
    },
    {
      "key": "tracking_number",
      "sqlType": "TEXT"
    },
    {
      "key": "customer_note",
      "sqlType": "TEXT"
    },
    {
      "key": "internal_note",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "updated_at",
      "sqlType": "TEXT"
    },
    {
      "key": "paid_at",
      "sqlType": "TEXT"
    },
    {
      "key": "shipped_at",
      "sqlType": "TEXT"
    },
    {
      "key": "delivered_at",
      "sqlType": "TEXT"
    },
    {
      "key": "expires_at",
      "sqlType": "TEXT"
    },
    {
      "key": "stock_released",
      "sqlType": "INTEGER"
    },
    {
      "key": "first_viewed_at",
      "sqlType": "TEXT"
    },
    {
      "key": "first_viewed_by",
      "sqlType": "TEXT"
    },
    {
      "key": "assigned_to",
      "sqlType": "TEXT"
    },
    {
      "key": "assigned_at",
      "sqlType": "TEXT"
    },
    {
      "key": "payment_intent",
      "sqlType": "TEXT"
    },
    {
      "key": "refunded_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "payment_failed_at",
      "sqlType": "TEXT"
    },
    {
      "key": "pay_token_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "payment_provider",
      "sqlType": "TEXT"
    },
    {
      "key": "provider_order_id",
      "sqlType": "TEXT"
    },
    {
      "key": "provider_capture_id",
      "sqlType": "TEXT"
    },
    {
      "key": "vehicle_note",
      "sqlType": "TEXT"
    },
    {
      "key": "fit_confirmed_at",
      "sqlType": "TEXT"
    },
    {
      "key": "ship_zone",
      "sqlType": "TEXT"
    },
    {
      "key": "tax_rate_bps",
      "sqlType": "INTEGER"
    },
    {
      "key": "dispute_at",
      "sqlType": "TEXT"
    },
    {
      "key": "dispute_result",
      "sqlType": "TEXT"
    },
    {
      "key": "dispute_closed_at",
      "sqlType": "TEXT"
    },
    {
      "key": "refund_closed",
      "sqlType": "INTEGER"
    },
    {
      "key": "bill_name",
      "sqlType": "TEXT"
    },
    {
      "key": "bill_line1",
      "sqlType": "TEXT"
    },
    {
      "key": "bill_line2",
      "sqlType": "TEXT"
    },
    {
      "key": "bill_city",
      "sqlType": "TEXT"
    },
    {
      "key": "bill_region",
      "sqlType": "TEXT"
    },
    {
      "key": "bill_postal",
      "sqlType": "TEXT"
    },
    {
      "key": "bill_country",
      "sqlType": "TEXT"
    },
    {
      "key": "billing_differs",
      "sqlType": "INTEGER"
    },
    {
      "key": "risk_level",
      "sqlType": "TEXT"
    },
    {
      "key": "risk_notes",
      "sqlType": "TEXT"
    },
    {
      "key": "seller_protection",
      "sqlType": "TEXT"
    },
    {
      "key": "tracking_pushed_number",
      "sqlType": "TEXT"
    },
    {
      "key": "tracking_pushed_at",
      "sqlType": "TEXT"
    },
    {
      "key": "tax_exempt",
      "sqlType": "INTEGER"
    },
    {
      "key": "tax_exempt_cert",
      "sqlType": "TEXT"
    }
  ],
  "parts_requests": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "email",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "make",
      "sqlType": "TEXT"
    },
    {
      "key": "model",
      "sqlType": "TEXT"
    },
    {
      "key": "year",
      "sqlType": "TEXT"
    },
    {
      "key": "vin",
      "sqlType": "TEXT"
    },
    {
      "key": "part_description",
      "sqlType": "TEXT"
    },
    {
      "key": "status",
      "sqlType": "TEXT"
    },
    {
      "key": "admin_note",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "updated_at",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "category",
      "sqlType": "TEXT"
    },
    {
      "key": "part_type",
      "sqlType": "TEXT"
    },
    {
      "key": "part_other",
      "sqlType": "TEXT"
    },
    {
      "key": "options",
      "sqlType": "TEXT"
    },
    {
      "key": "part_number",
      "sqlType": "TEXT"
    },
    {
      "key": "zip",
      "sqlType": "TEXT"
    },
    {
      "key": "source",
      "sqlType": "TEXT"
    },
    {
      "key": "form_version",
      "sqlType": "TEXT"
    },
    {
      "key": "ticket_id",
      "sqlType": "TEXT"
    }
  ],
  "password_resets": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "token_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "expires_at",
      "sqlType": "TEXT"
    },
    {
      "key": "used_at",
      "sqlType": "TEXT"
    },
    {
      "key": "requested_from",
      "sqlType": "TEXT"
    }
  ],
  "paypal_events": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "type",
      "sqlType": "TEXT"
    },
    {
      "key": "order_id",
      "sqlType": "TEXT"
    },
    {
      "key": "outcome",
      "sqlType": "TEXT"
    },
    {
      "key": "note",
      "sqlType": "TEXT"
    },
    {
      "key": "received_at",
      "sqlType": "TEXT"
    },
    {
      "key": "processed_at",
      "sqlType": "TEXT"
    }
  ],
  "phone_verifications": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "action",
      "sqlType": "TEXT"
    },
    {
      "key": "outcome",
      "sqlType": "TEXT"
    },
    {
      "key": "phone_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "phone_last4",
      "sqlType": "TEXT"
    },
    {
      "key": "country_prefix",
      "sqlType": "TEXT"
    },
    {
      "key": "billed",
      "sqlType": "INTEGER"
    },
    {
      "key": "http_status",
      "sqlType": "INTEGER"
    },
    {
      "key": "ip_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "detail",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "plate_lookups": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "plate",
      "sqlType": "TEXT"
    },
    {
      "key": "state",
      "sqlType": "TEXT"
    },
    {
      "key": "outcome",
      "sqlType": "TEXT"
    },
    {
      "key": "source",
      "sqlType": "TEXT"
    },
    {
      "key": "billed",
      "sqlType": "INTEGER"
    },
    {
      "key": "http_status",
      "sqlType": "INTEGER"
    },
    {
      "key": "vin",
      "sqlType": "TEXT"
    },
    {
      "key": "vehicle_json",
      "sqlType": "TEXT"
    },
    {
      "key": "ip_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "duration_ms",
      "sqlType": "INTEGER"
    },
    {
      "key": "detail",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "product_fitments": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "product_id",
      "sqlType": "TEXT"
    },
    {
      "key": "make_id",
      "sqlType": "TEXT"
    },
    {
      "key": "model_id",
      "sqlType": "TEXT"
    },
    {
      "key": "year_from",
      "sqlType": "INTEGER"
    },
    {
      "key": "year_to",
      "sqlType": "INTEGER"
    },
    {
      "key": "engine",
      "sqlType": "TEXT"
    },
    {
      "key": "trim",
      "sqlType": "TEXT"
    },
    {
      "key": "position",
      "sqlType": "TEXT"
    },
    {
      "key": "notes",
      "sqlType": "TEXT"
    }
  ],
  "product_images": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "product_id",
      "sqlType": "TEXT"
    },
    {
      "key": "url",
      "sqlType": "TEXT"
    },
    {
      "key": "storage_key",
      "sqlType": "TEXT"
    },
    {
      "key": "alt",
      "sqlType": "TEXT"
    },
    {
      "key": "sort_order",
      "sqlType": "INTEGER"
    },
    {
      "key": "is_primary",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "product_specs": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "product_id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "value",
      "sqlType": "TEXT"
    },
    {
      "key": "sort_order",
      "sqlType": "INTEGER"
    }
  ],
  "products": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "slug",
      "sqlType": "TEXT"
    },
    {
      "key": "sku",
      "sqlType": "TEXT"
    },
    {
      "key": "oem_part_number",
      "sqlType": "TEXT"
    },
    {
      "key": "mfr_part_number",
      "sqlType": "TEXT"
    },
    {
      "key": "brand_id",
      "sqlType": "TEXT"
    },
    {
      "key": "category_id",
      "sqlType": "TEXT"
    },
    {
      "key": "subcategory_id",
      "sqlType": "TEXT"
    },
    {
      "key": "description",
      "sqlType": "TEXT"
    },
    {
      "key": "short_description",
      "sqlType": "TEXT"
    },
    {
      "key": "condition",
      "sqlType": "TEXT"
    },
    {
      "key": "status",
      "sqlType": "TEXT"
    },
    {
      "key": "price_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "compare_at_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "cost_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "currency",
      "sqlType": "TEXT"
    },
    {
      "key": "tax_class",
      "sqlType": "TEXT"
    },
    {
      "key": "sale_starts_at",
      "sqlType": "TEXT"
    },
    {
      "key": "sale_ends_at",
      "sqlType": "TEXT"
    },
    {
      "key": "track_inventory",
      "sqlType": "INTEGER"
    },
    {
      "key": "stock_qty",
      "sqlType": "INTEGER"
    },
    {
      "key": "low_stock_threshold",
      "sqlType": "INTEGER"
    },
    {
      "key": "availability",
      "sqlType": "TEXT"
    },
    {
      "key": "location",
      "sqlType": "TEXT"
    },
    {
      "key": "supplier_id",
      "sqlType": "TEXT"
    },
    {
      "key": "weight_grams",
      "sqlType": "INTEGER"
    },
    {
      "key": "is_featured",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_by",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "updated_at",
      "sqlType": "TEXT"
    },
    {
      "key": "published_at",
      "sqlType": "TEXT"
    },
    {
      "key": "mileage_km",
      "sqlType": "INTEGER"
    },
    {
      "key": "engine_code",
      "sqlType": "TEXT"
    },
    {
      "key": "transmission_code",
      "sqlType": "TEXT"
    },
    {
      "key": "transmission_type",
      "sqlType": "TEXT"
    },
    {
      "key": "fuel_type",
      "sqlType": "TEXT"
    },
    {
      "key": "warranty",
      "sqlType": "TEXT"
    },
    {
      "key": "config_key",
      "sqlType": "TEXT"
    }
  ],
  "recovery_codes": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "code_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "used_at",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "refunds": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "order_id",
      "sqlType": "TEXT"
    },
    {
      "key": "provider",
      "sqlType": "TEXT"
    },
    {
      "key": "provider_refund_id",
      "sqlType": "TEXT"
    },
    {
      "key": "amount_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "reason",
      "sqlType": "TEXT"
    },
    {
      "key": "source",
      "sqlType": "TEXT"
    },
    {
      "key": "created_by",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "reason_code",
      "sqlType": "TEXT"
    },
    {
      "key": "parts_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "fee_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "shipping_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "tax_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "lines",
      "sqlType": "TEXT"
    },
    {
      "key": "overridden",
      "sqlType": "INTEGER"
    },
    {
      "key": "return_shipping_cents",
      "sqlType": "INTEGER"
    }
  ],
  "request_form_consents": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "purpose",
      "sqlType": "TEXT"
    },
    {
      "key": "request_id",
      "sqlType": "TEXT"
    },
    {
      "key": "plate_lookup_id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "email",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "terms_version",
      "sqlType": "TEXT"
    },
    {
      "key": "privacy_version",
      "sqlType": "TEXT"
    },
    {
      "key": "statement_text",
      "sqlType": "TEXT"
    },
    {
      "key": "form_version",
      "sqlType": "TEXT"
    },
    {
      "key": "ip_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "accepted_at",
      "sqlType": "TEXT"
    }
  ],
  "returns": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "order_id",
      "sqlType": "TEXT"
    },
    {
      "key": "rma_number",
      "sqlType": "TEXT"
    },
    {
      "key": "status",
      "sqlType": "TEXT"
    },
    {
      "key": "reason_code",
      "sqlType": "TEXT"
    },
    {
      "key": "note",
      "sqlType": "TEXT"
    },
    {
      "key": "label_cost_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "return_carrier",
      "sqlType": "TEXT"
    },
    {
      "key": "return_tracking",
      "sqlType": "TEXT"
    },
    {
      "key": "created_by",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "updated_at",
      "sqlType": "TEXT"
    },
    {
      "key": "received_at",
      "sqlType": "TEXT"
    }
  ],
  "saved_parts": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "product_id",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "sessions": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "expires_at",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "user_agent",
      "sqlType": "TEXT"
    },
    {
      "key": "kind",
      "sqlType": "TEXT"
    },
    {
      "key": "token_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "absolute_expires_at",
      "sqlType": "TEXT"
    },
    {
      "key": "last_seen_at",
      "sqlType": "TEXT"
    },
    {
      "key": "ip",
      "sqlType": "TEXT"
    },
    {
      "key": "ua_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "revoked_at",
      "sqlType": "TEXT"
    }
  ],
  "settings": [
    {
      "key": "key",
      "sqlType": "TEXT"
    },
    {
      "key": "value",
      "sqlType": "TEXT"
    },
    {
      "key": "updated_at",
      "sqlType": "TEXT"
    }
  ],
  "shipping_rates": [
    {
      "key": "zone_id",
      "sqlType": "TEXT"
    },
    {
      "key": "class",
      "sqlType": "TEXT"
    },
    {
      "key": "first_cents",
      "sqlType": "INTEGER"
    },
    {
      "key": "extra_cents",
      "sqlType": "INTEGER"
    }
  ],
  "shipping_zones": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "states",
      "sqlType": "TEXT"
    },
    {
      "key": "sort_order",
      "sqlType": "INTEGER"
    },
    {
      "key": "is_active",
      "sqlType": "INTEGER"
    }
  ],
  "sms_consent_events": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "consented",
      "sqlType": "INTEGER"
    },
    {
      "key": "source",
      "sqlType": "TEXT"
    },
    {
      "key": "reference_id",
      "sqlType": "TEXT"
    },
    {
      "key": "consent_version",
      "sqlType": "TEXT"
    },
    {
      "key": "consent_text",
      "sqlType": "TEXT"
    },
    {
      "key": "recorded_at",
      "sqlType": "TEXT"
    }
  ],
  "stripe_events": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "type",
      "sqlType": "TEXT"
    },
    {
      "key": "order_id",
      "sqlType": "TEXT"
    },
    {
      "key": "outcome",
      "sqlType": "TEXT"
    },
    {
      "key": "note",
      "sqlType": "TEXT"
    },
    {
      "key": "received_at",
      "sqlType": "TEXT"
    },
    {
      "key": "processed_at",
      "sqlType": "TEXT"
    }
  ],
  "suppliers": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "email",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "notes",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "tax_rates": [
    {
      "key": "state",
      "sqlType": "TEXT"
    },
    {
      "key": "rate_bps",
      "sqlType": "INTEGER"
    },
    {
      "key": "tax_shipping",
      "sqlType": "INTEGER"
    },
    {
      "key": "note",
      "sqlType": "TEXT"
    },
    {
      "key": "is_active",
      "sqlType": "INTEGER"
    }
  ],
  "terms_acceptances": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "order_id",
      "sqlType": "TEXT"
    },
    {
      "key": "terms_version",
      "sqlType": "TEXT"
    },
    {
      "key": "terms_text",
      "sqlType": "TEXT"
    },
    {
      "key": "ip_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "accepted_at",
      "sqlType": "TEXT"
    }
  ],
  "ticket_attachments": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "ticket_id",
      "sqlType": "TEXT"
    },
    {
      "key": "message_id",
      "sqlType": "TEXT"
    },
    {
      "key": "storage_key",
      "sqlType": "TEXT"
    },
    {
      "key": "filename",
      "sqlType": "TEXT"
    },
    {
      "key": "content_type",
      "sqlType": "TEXT"
    },
    {
      "key": "size_bytes",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "ticket_messages": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "ticket_id",
      "sqlType": "TEXT"
    },
    {
      "key": "seq",
      "sqlType": "INTEGER"
    },
    {
      "key": "sender",
      "sqlType": "TEXT"
    },
    {
      "key": "author_id",
      "sqlType": "TEXT"
    },
    {
      "key": "author_name",
      "sqlType": "TEXT"
    },
    {
      "key": "body",
      "sqlType": "TEXT"
    },
    {
      "key": "is_internal",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "tickets": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "number",
      "sqlType": "INTEGER"
    },
    {
      "key": "type",
      "sqlType": "TEXT"
    },
    {
      "key": "status",
      "sqlType": "TEXT"
    },
    {
      "key": "priority",
      "sqlType": "TEXT"
    },
    {
      "key": "subject",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "email",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "order_id",
      "sqlType": "TEXT"
    },
    {
      "key": "order_number",
      "sqlType": "TEXT"
    },
    {
      "key": "part_name",
      "sqlType": "TEXT"
    },
    {
      "key": "assigned_to",
      "sqlType": "TEXT"
    },
    {
      "key": "assigned_name",
      "sqlType": "TEXT"
    },
    {
      "key": "access_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "source",
      "sqlType": "TEXT"
    },
    {
      "key": "unread_customer",
      "sqlType": "INTEGER"
    },
    {
      "key": "unread_staff",
      "sqlType": "INTEGER"
    },
    {
      "key": "first_response_at",
      "sqlType": "TEXT"
    },
    {
      "key": "resolved_at",
      "sqlType": "TEXT"
    },
    {
      "key": "closed_at",
      "sqlType": "TEXT"
    },
    {
      "key": "last_message_at",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "updated_at",
      "sqlType": "TEXT"
    }
  ],
  "user_addresses": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "label",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "line1",
      "sqlType": "TEXT"
    },
    {
      "key": "line2",
      "sqlType": "TEXT"
    },
    {
      "key": "city",
      "sqlType": "TEXT"
    },
    {
      "key": "region",
      "sqlType": "TEXT"
    },
    {
      "key": "postal",
      "sqlType": "TEXT"
    },
    {
      "key": "country",
      "sqlType": "TEXT"
    },
    {
      "key": "is_default",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "updated_at",
      "sqlType": "TEXT"
    }
  ],
  "user_vehicles": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "user_id",
      "sqlType": "TEXT"
    },
    {
      "key": "vin",
      "sqlType": "TEXT"
    },
    {
      "key": "year",
      "sqlType": "INTEGER"
    },
    {
      "key": "make_slug",
      "sqlType": "TEXT"
    },
    {
      "key": "make_name",
      "sqlType": "TEXT"
    },
    {
      "key": "model_slug",
      "sqlType": "TEXT"
    },
    {
      "key": "model_name",
      "sqlType": "TEXT"
    },
    {
      "key": "engine",
      "sqlType": "TEXT"
    },
    {
      "key": "trim",
      "sqlType": "TEXT"
    },
    {
      "key": "is_current",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ],
  "users": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "email",
      "sqlType": "TEXT"
    },
    {
      "key": "password_hash",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "phone",
      "sqlType": "TEXT"
    },
    {
      "key": "role",
      "sqlType": "TEXT"
    },
    {
      "key": "is_active",
      "sqlType": "INTEGER"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    },
    {
      "key": "last_login_at",
      "sqlType": "TEXT"
    },
    {
      "key": "totp_secret",
      "sqlType": "TEXT"
    },
    {
      "key": "totp_enabled",
      "sqlType": "INTEGER"
    },
    {
      "key": "totp_confirmed_at",
      "sqlType": "TEXT"
    },
    {
      "key": "totp_last_step",
      "sqlType": "INTEGER"
    },
    {
      "key": "password_changed_at",
      "sqlType": "TEXT"
    },
    {
      "key": "must_change_password",
      "sqlType": "INTEGER"
    },
    {
      "key": "phone_verified_at",
      "sqlType": "TEXT"
    },
    {
      "key": "notify_orders",
      "sqlType": "INTEGER"
    },
    {
      "key": "tax_exempt",
      "sqlType": "INTEGER"
    },
    {
      "key": "tax_exempt_cert",
      "sqlType": "TEXT"
    },
    {
      "key": "tax_exempt_expires",
      "sqlType": "TEXT"
    }
  ],
  "vehicle_makes": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "slug",
      "sqlType": "TEXT"
    },
    {
      "key": "logo_slug",
      "sqlType": "TEXT"
    },
    {
      "key": "is_featured",
      "sqlType": "INTEGER"
    }
  ],
  "vehicle_models": [
    {
      "key": "id",
      "sqlType": "TEXT"
    },
    {
      "key": "make_id",
      "sqlType": "TEXT"
    },
    {
      "key": "name",
      "sqlType": "TEXT"
    },
    {
      "key": "slug",
      "sqlType": "TEXT"
    }
  ],
  "vin_lookups": [
    {
      "key": "vin",
      "sqlType": "TEXT"
    },
    {
      "key": "decoded_json",
      "sqlType": "TEXT"
    },
    {
      "key": "provider",
      "sqlType": "TEXT"
    },
    {
      "key": "created_at",
      "sqlType": "TEXT"
    }
  ]
};
