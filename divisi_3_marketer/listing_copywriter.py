"""
Akshara Gaming Center - Divisi 3: Creative & SEO Listing (The Marketer)
Generator deskripsi produk dan judul listing Shopee yang aman dari blacklist algoritma hak cipta (DMCA-safe),
Pasal 14080-safe (tanpa URL eksternal, tanpa emoji dekoratif, tanpa kata terlarang), dan menyertakan disclaimer pembeli.
"""

from typing import Dict

BUYER_DISCLAIMER_TEXT = (
    "CATATAN PENTING PEMBELI (WAJIB DIBACA):\n"
    "- Mohon konfirmasi ketersediaan stok, edisi, serta harga terbaru kepada admin melalui fitur pesan toko sebelum melakukan checkout.\n"
    "- Harga dan stok sewaktu-waktu dapat menyesuaikan ketersediaan distributor resmi. Jika terjadi ketidaksesuaian harga atau stok saat pesanan masuk, admin berhak mengonfirmasi ulang atau membatalkan pesanan demi menjaga transparansi transaksi.\n"
    "- Pastikan perangkat PC Anda memenuhi spesifikasi minimum game dan wilayah aktivasi yang tertera pada deskripsi produk.\n"
    "- Dengan melakukan pemesanan, pembeli dianggap telah membaca, memahami, dan menyetujui seluruh deskripsi, aturan garansi, serta syarat dan ketentuan toko."
)


class ListingCopywriter:
    @staticmethod
    def generate_shopee_listing(product_name: str) -> Dict[str, str]:
        """
        Menghasilkan judul dan deskripsi listing Shopee yang bersih, aman Pasal 14080,
        bebas URL eksternal, dan dilengkapi disclaimer pembeli standar toko.
        """
        if "minecraft" in product_name.lower():
            title = "Minecraft Java & Bedrock Edition Game PC - Redeem Code"
            description = (
                "Akshara Gaming Center - Original PC Game Edition\n"
                f"{title}\n"
                "--------------------------------------------------\n"
                "DETAIL PRODUK:\n"
                "- Termasuk 2 Edisi Sekaligus: Java Edition + Bedrock Edition untuk PC Windows.\n"
                "- Mendukung multiplayer server resmi dan cross-play Bedrock sesuai ketentuan publisher.\n"
                "- Region: Global (Aktif dimainkan di Indonesia).\n"
                "- Perlindungan: Sertifikat Garansi Resmi Toko (30 Hari).\n\n"
                "KELENGKAPAN PENGIRIMAN & GARANSI:\n"
                "1. Paket Kartu Panduan Aktivasi dan Sertifikat Garansi Resmi (30 Hari).\n"
                "2. Dukungan panduan penggunaan langkah demi langkah setiap hari.\n\n"
                "SYARAT DAN KETENTUAN GARANSI RESMI:\n"
                "- Wajib merekam video layar (Screen Recording) tanpa jeda (no-cut) dari awal penerimaan hingga proses aktivasi berhasil.\n"
                "- Dilarang mengubah pengaturan region atau data keamanan tanpa konfirmasi tim CS.\n"
                "- Klik \"Pesanan Diterima\" dan berikan ulasan bintang 5 setelah proses berhasil untuk mengaktifkan masa garansi 30 hari.\n\n"
                f"{BUYER_DISCLAIMER_TEXT}"
            )
        elif "tf2" in product_name.lower():
            title = "Mann Co Supply Crate Key TF2 Game PC Steam - CD-Key"
            description = (
                "Akshara Gaming Center - Original PC Game Item\n"
                f"{title}\n"
                "--------------------------------------------------\n"
                "MEKANISME PEMROSESAN:\n"
                "1. Cantumkan Steam Trade URL resmi pada catatan pesanan atau fitur pesan toko.\n"
                "2. Pesanan diproses sesuai antrean transaksi resmi dan panduan pengiriman toko.\n"
                "3. Sertifikat Garansi Resmi Toko disertakan sesuai ketentuan.\n\n"
                f"{BUYER_DISCLAIMER_TEXT}"
            )
        else:
            title = f"{product_name} Game PC Steam - Original"
            description = (
                f"Akshara Gaming Center - {title}\n"
                "--------------------------------------------------\n"
                "DETAIL PRODUK:\n"
                f"- Judul: {product_name}\n"
                "- Region: Global (Aktif dimainkan di Indonesia)\n"
                "- Perlindungan: Sertifikat Garansi Resmi Toko (30 Hari)\n\n"
                f"{BUYER_DISCLAIMER_TEXT}"
            )

        return {
            "title": title,
            "description": description,
        }
