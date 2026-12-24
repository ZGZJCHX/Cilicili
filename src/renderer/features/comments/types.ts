export interface Picture { img_src: string; img_width: number; img_height: number; img_size: number }
export interface Emote { url: string; gif_url?: string; meta?: { size?: number } }
export interface JumpUrl { title?: string; pc_url?: string; match_once?: boolean; extra?: { is_word_search?: boolean; goods_prefetched_cache?: string; goods_item_id?: string | number } }
export interface Content {
  message: string
  emote?: Record<string, Emote>
  members?: { mid: string; uname: string }[]
  at_name_to_mid_str?: Record<string, string>
  jump_url?: Record<string, JumpUrl>
  pictures?: Picture[]
  vote?: { id: number; title: string; url: string }
}
export interface Reply {
  rpid_str: string; mid_str: string; root_str: string; parent_str: string; dialog_str: string
  ctime: number; like: number; action: number; rcount: number; invisible?: boolean
  member: { mid: string; uname: string; avatar: string; level_info?: { current_level: number }; is_senior_member?: number; fans_detail?: null | { medal_name: string; level?: number } }
  content: Content
  replies: Reply[] | null
  up_action?: { like?: boolean; reply?: boolean }
  reply_control?: { location?: string; is_up_top?: boolean; is_note_v2?: boolean; is_note?: boolean }
  dynamic_id_str?: string; note_cvid_str?: string
  card_label?: { text_content: string }[]
}
export interface MainData {
  cursor: { is_end: boolean; mode: number; all_count: number; support_mode: number[]; pagination_reply?: { next_offset?: string } }
  replies: Reply[] | null
  top_replies: Reply[] | null
  upper: { mid: number }
  control?: { input_disable?: boolean; root_input_text?: string; upload_picture_icon_state?: number }
  config?: { read_only?: boolean }
}
export interface SubData { page: { num: number; size: number; count: number }; root: Reply; replies: Reply[] | null; upper?: { mid: number } }
