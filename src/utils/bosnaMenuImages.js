// Makarabosna.com'daki menü kartlarıyla aynı yerel ürün fotoğrafları ve eşleme kuralları.
// Firebase'de ürün görseli yoksa çalışır; başka şubenin katalog verisini okumaz.
import makara25 from '../assets/menu-thumbs/1 (25).webp';
import makara29 from '../assets/menu-thumbs/1 (29).webp';
import makara24 from '../assets/menu-thumbs/1 (24).webp';
import makara27 from '../assets/menu-thumbs/1 (27).webp';
import frambuaz20 from '../assets/menu-thumbs/1 (20).webp';
import kahveCekirdegi21 from '../assets/menu-thumbs/1 (21).webp';
import yerFistigi15 from '../assets/menu-thumbs/1 (15).webp';
import limon19 from '../assets/menu-thumbs/1 (19).webp';
import mangoJpeg from '../assets/menu-thumbs/mango.webp';
import tiramisuJpeg from '../assets/menu-thumbs/tiramisu.webp';
import antepJpeg from '../assets/menu-thumbs/antep.webp';
import fistikcupJpeg from '../assets/menu-thumbs/fistikcup.webp';
import keskulJpeg from '../assets/menu-thumbs/keskul.webp';
import franJpeg from '../assets/menu-thumbs/fran.webp';
import incirJpeg from '../assets/menu-thumbs/incir.webp';
import lotusJpeg from '../assets/menu-thumbs/lotus.webp';
import magnoJpg from '../assets/menu-thumbs/magno.webp';
import brestJpeg from '../assets/menu-thumbs/brest.webp';
import cupprofitJpeg from '../assets/menu-thumbs/cupprofit.webp';
import cilek18 from '../assets/menu-thumbs/1 (18).webp';
import yabanMersini22 from '../assets/menu-thumbs/1 (22).webp';
import kruvasan26 from '../assets/menu-thumbs/1 (26).webp';
import cilekliMagnolya6 from '../assets/menu-thumbs/1 (6).webp';
import snickers11 from '../assets/menu-thumbs/1 (11).webp';
import alacatiMuhallebisi4 from '../assets/menu-thumbs/1 (4).webp';
import limonluCheesecake16 from '../assets/menu-thumbs/1 (16).webp';
import fransizProfiterol9 from '../assets/menu-thumbs/1 (9).webp';
import sanSebastian13 from '../assets/menu-thumbs/1 (13).webp';
import makaraWebp from '../assets/menu-thumbs/makara.webp';
import bolJpg from '../assets/menu-thumbs/bol.webp';
import bogurtJpeg from '../assets/menu-thumbs/bogurt.webp';
import findikJpeg from '../assets/menu-thumbs/fındık.webp';
import seftaJpg from '../assets/menu-thumbs/sefta.webp';
import carkJpg from '../assets/menu-thumbs/cark.webp';
import yerJpg from '../assets/menu-thumbs/yer.webp';
import portaJpg from '../assets/menu-thumbs/porta.webp';
import bardakJpg from '../assets/menu-thumbs/bardak.webp';
import klasikJpg from '../assets/menu-thumbs/klasik.webp';
import kovaJpg from '../assets/menu-thumbs/kova.webp';
import ekstraJpeg from '../assets/menu-thumbs/ekstra.webp';
import frozenJpg from '../assets/menu-thumbs/frozen.webp';
import cupbarPng from '../assets/menu-thumbs/cupbar.webp';
import fracupPng from '../assets/menu-thumbs/fracup.webp';
import vanilyaPng from '../assets/menu-thumbs/vanilya.webp';
import baklavaJpg from '../assets/menu-thumbs/baklava.webp';
import malagaframbuazJpg from '../assets/menu-thumbs/malagaframbuaz.webp';
import mixprofiterolJpg from '../assets/menu-thumbs/mixprofiterol.webp';
import spangleJpg from '../assets/menu-thumbs/spangle.webp';
import kadayifJpg from '../assets/menu-thumbs/kadayif.webp';
import armutJpg from '../assets/menu-thumbs/armut.webp';
import elmaJpg from '../assets/menu-thumbs/elma.webp';
import iceceksJpg from '../assets/menu-thumbs/iceceks.webp';
import rollframJpg from '../assets/menu-thumbs/rollfram.webp';
import rollfistikJpg from '../assets/menu-thumbs/rollfıstık.webp';
import rollbeyazJpg from '../assets/menu-thumbs/rollbeyaz.webp';
import rollklasJpg from '../assets/menu-thumbs/rollklas.webp';
import lotuscupJpg from '../assets/menu-thumbs/lotuscup.webp';
import oreocupJpg from '../assets/menu-thumbs/oreocup.webp';
import framwaffleJpg from '../assets/menu-thumbs/framwaffle.webp';
import antepkruJpg from '../assets/menu-thumbs/antepkru.webp';
import framkruJpg from '../assets/menu-thumbs/framkru.webp';
import v60Jpg from '../assets/menu-thumbs/V60.webp';
import btiramisuJpg from '../assets/menu-thumbs/btiramisu.webp';

export const bosnaMenuPlaceholder = makaraWebp;

export function resolveBosnaMenuImage(product, categoryName) {
    // Türkçe karakterleri normalize et (İ -> i, ı -> i, ş -> s, ç -> c, ğ -> g, ü -> u, ö -> o)
    const normalizeTurkish = (str) => {
      if (!str) return ''
      // Türkçe locale ile küçük harfe çevir (İ -> i doğru çalışır)
      let normalized = str.toLocaleLowerCase('tr-TR')
      // Sonra diğer Türkçe karakterleri normalize et
      return normalized
        .replace(/ı/g, 'i')
        .replace(/ş/g, 's')
        .replace(/ç/g, 'c')
        .replace(/ğ/g, 'g')
        .replace(/ü/g, 'u')
        .replace(/ö/g, 'o')
        .trim()
    }
    
    const productName = normalizeTurkish(String(product?.name || ''))
    const categoryNameLower = normalizeTurkish(String(categoryName || ''))
    
    // İÇECEK KATEGORİLERİ İÇİN EN ÖNCELİKLİ KONTROL - HİÇBİR ŞEY KONTROL ETMEDEN ÖNCE
    const checkIfIcecek = (catName) => {
      if (!catName) return false
      const normalized = normalizeTurkish(catName)
      return normalized.includes('icecek') && 
             (normalized.includes('sicak') || normalized.includes('soguk'))
    }
    
    // Kategori adı ile kontrol et
    if (checkIfIcecek(categoryName)) {
      // Sıcak içeceklerde V60 ile başlayanlar için özel görsel
      if (categoryName && normalizeTurkish(categoryName).includes('sicak') && 
          productName.startsWith('v60')) {
        return v60Jpg
      }
      return iceceksJpg // Direkt döndür, hiçbir şey kontrol etme
    }
    
    // Assets'ten görselleri kontrol et (öncelikli)
    // MAKARALAR KATEGORİSİ
    if (categoryNameLower.includes('makara')) {
      // Sade Tarçınlı
      if (productName.includes('sade tarcinli') || productName.includes('sade tarcin') || 
          productName.includes('sade tarçınlı') || productName.includes('sade tarçın')) {
        return makara25
      }
      // Tarçınlı Çikolatalı
      if (productName.includes('tarcinli cikolatali') || productName.includes('tarcin cikolata') || 
          productName.includes('tarcinli cikolata') || productName.includes('tarçınlı çikolatalı') || 
          productName.includes('tarçın çikolata') || productName.includes('tarçınlı çikolata')) {
        return makara25
      }
      // Antep Fıstıklı
      if (productName.includes('antep fistikli') || productName.includes('antep fistik') || 
          productName.includes('antep fıstıklı') || productName.includes('antep fıstık')) {
        return makara29
      }
      // Lotuslu
      if (productName.includes('lotuslu') || productName.includes('lotus')) {
        return makara25
      }
      // Oreolu
      if (productName.includes('oreolu') || productName.includes('oreo')) {
        return makara24
      }
      // Çilekli
      if (productName.includes('cilekli') || productName.includes('cilek') || 
          productName.includes('çilekli') || productName.includes('çilek')) {
        return makara27
      }
      // Makara Cup Bol çikolatalı
      if (productName.includes('cup') && (productName.includes('bol cikolatali') || 
          productName.includes('bol çikolatalı') || productName.includes('bol cikolata') ||
          productName.includes('bol çikolata'))) {
        return bolJpg
      }
      // Makara Cup Bardak
      if (productName.includes('cup') && productName.includes('bardak')) {
        return cupbarPng
      }
    }
    
    // FRANSIZ PASTALARI KATEGORİSİ
    if (categoryNameLower.includes('fransız') || categoryNameLower.includes('fransiz')) {
      // Armut fransız pasta
      if (productName.includes('armut')) {
        return armutJpg
      }
      // Elma fransız pasta (fransiz veya fırasız yazımı)
      if (productName.includes('elma')) {
        return elmaJpg
      }
      if (productName.includes('frambuaz')) {
        return frambuaz20
      }
      if (productName.includes('kahve çekirdeği') || productName.includes('kahve cekirdegi')) {
        return kahveCekirdegi21
      }
      if (productName.includes('limon')) {
        return limon19
      }
      if (productName.includes('mango')) {
        return mangoJpeg
      }
      if (productName.includes('cilek') || productName.includes('çilek')) {
        return cilek18
      }
      if (productName.includes('yaban mersini') || productName.includes('yabanmersini')) {
        return yabanMersini22
      }
      if (productName.includes('antep fıstığı') || productName.includes('antep fistigi') || productName.includes('antep fıstık') || productName.includes('antep fistik')) {
        return antepJpeg
      }
      if (productName.includes('badem')) {
        return yerFistigi15
      }
      if (productName.includes('bogurtlen') || productName.includes('böğürtlen')) {
        return bogurtJpeg
      }
      if (productName.includes('findik') || productName.includes('fındık')) {
        return findikJpeg
      }
      if (productName.includes('seftali') || productName.includes('şeftali')) {
        return seftaJpg
      }
      if (productName.includes('carkifelek') || productName.includes('çarkıfelek')) {
        return carkJpg
      }
      if (productName.includes('yer fistigi') || productName.includes('yer fıstığı') || 
          productName.includes('yer fistik') || productName.includes('yer fıstık')) {
        return yerJpg
      }
      if (productName.includes('portakal')) {
        return portaJpg
      }
      // Vanilya Çubuğu Fransız Pasta
      if (productName.includes('vanilya') || productName.includes('vanilya cubugu') || productName.includes('vanilya çubuğu')) {
        return vanilyaPng
      }
    }
    
    // KRUVASANLAR KATEGORİSİ
    if (categoryNameLower.includes('kruvasan') || categoryNameLower.includes('kruvasan')) {
      // Antep Fıstıklı Roll Kruvasan
      if ((productName.includes('antep') || productName.includes('antep')) && 
          (productName.includes('fistikli') || productName.includes('fıstıklı') || 
           productName.includes('fistik') || productName.includes('fıstık')) && 
          productName.includes('roll')) {
        return rollfistikJpg
      }
      // Frambuazlı-Çilekli Roll Kruvasan
      if ((productName.includes('frambuazli') || productName.includes('frambuazlı')) && 
          (productName.includes('cilekli') || productName.includes('çilekli')) && 
          productName.includes('roll')) {
        return rollframJpg
      }
      // Oreo Roll Kruvasan
      if ((productName.includes('oreo') || productName.includes('oreolu')) && 
          productName.includes('roll')) {
        return rollbeyazJpg
      }
      // Sade Roll Kruvasan
      if ((productName.includes('sade') || productName.includes('sade')) && 
          productName.includes('roll')) {
        return rollklasJpg
      }
      // Antep Fıstıklı Kruvasan (roll olmayan)
      if ((productName.includes('antep') || productName.includes('antep')) && 
          (productName.includes('fistikli') || productName.includes('fıstıklı') || 
           productName.includes('fistik') || productName.includes('fıstık')) && 
          !productName.includes('roll')) {
        return antepkruJpg
      }
      // Frambuazlı-Çilekli Kruvasan (roll olmayan)
      if ((productName.includes('frambuazli') || productName.includes('frambuazlı')) && 
          (productName.includes('cilekli') || productName.includes('çilekli')) && 
          !productName.includes('roll')) {
        return framkruJpg
      }
      // Çikolatalı Roll Kruvasan için görsel kaldırıldı
      if (productName.includes('cikolatali roll kruvasan') || productName.includes('çikolatalı roll kruvasan')) {
        // Bu ürün için görsel döndürme, varsayılan görsel kullanılacak
      } else {
        return kruvasan26
      }
    }
    
    // SÜTLÜ TATLILAR VE PASTALAR KATEGORİSİ
    if (categoryNameLower.includes('sütlü') || categoryNameLower.includes('sutlu') || categoryNameLower.includes('tatlı') || categoryNameLower.includes('tatli')) {
      if (productName.includes('çilekli magnolya') || productName.includes('cilekli magnolya')) {
        return cilekliMagnolya6
      }
      if (productName.includes('snickers')) {
        return snickers11
      }
      if (productName.includes('alaçatı') || productName.includes('alacati')) {
        return alacatiMuhallebisi4
      }
      if (productName.includes('limonlu cheesecake') || productName.includes('limon cheesecake')) {
        return limonluCheesecake16
      }
      if (productName.includes('mix profiterol')) {
        return mixprofiterolJpg
      }
      if (productName.includes('fransız profiterol') || productName.includes('fransiz profiterol')) {
        return franJpeg
      }
      if (productName.includes('san sebastian') || productName.includes('san sebastian')) {
        return sanSebastian13
      }
      if (productName.includes('incir')) {
        return incirJpeg
      }
      // Belçika Çikolatalı Tiramisu (normalize: belcika, tiramisu)
      if ((productName.includes('belcika') || productName.includes('belçika')) && productName.includes('tiramisu')) {
        return btiramisuJpg
      }
      if (productName.includes('tiramisu')) {
        return tiramisuJpeg
      }
      // Lotus Cup
      if (productName.includes('lotus') && productName.includes('cup')) {
        return lotuscupJpg
      }
      // Oreo Cup
      if ((productName.includes('oreo') || productName.includes('oreolu')) && productName.includes('cup')) {
        return oreocupJpg
      }
      if (productName.includes('antep fıstıklı cup') || productName.includes('antep fistikli cup') || (productName.includes('cup') && productName.includes('antep'))) {
        return fistikcupJpeg
      }
      if (productName.includes('keşkül') || productName.includes('keskul')) {
        return keskulJpeg
      }
      if (productName.includes('lotus') && productName.includes('chesecake')) {
        return lotusJpeg
      }
      if (productName.includes('lotus') && productName.includes('magnolia')) {
        return magnoJpg
      }
      if (productName.includes('paris') && productName.includes('brest')) {
        return brestJpeg
      }
      if (productName.includes('profiterol') && productName.includes('cup')) {
        return cupprofitJpeg
      }
      if (productName.includes('frambuaz') && productName.includes('cup')) {
        return fracupPng
      }
      if ((productName.includes('frambuazli malaga') || productName.includes('frambuazlı malaga') || productName.includes('frambuaz malaga')) && !productName.includes('cup')) {
        return malagaframbuazJpg
      }
      if (productName.includes('malaga')) {
        return fransizProfiterol9
      }
      if (productName.includes('baklava aski') || productName.includes('baklava aşkı') || productName.includes('baklava ask')) {
        return baklavaJpg
      }
      if (productName.includes('supangle') || productName.includes('supangle')) {
        return spangleJpg
      }
      if (productName.includes('sutlu antep kadayif') || productName.includes('sütlü antep kadayıf') || 
          (productName.includes('antep') && productName.includes('kadayif')) || 
          (productName.includes('antep') && productName.includes('kadayıf'))) {
        return kadayifJpg
      }
    }
    
    // WAFFLE KATEGORİSİ
    if (categoryNameLower.includes('waffle')) {
      // Frambuaz-Çilek Klasik Waffle
      if ((productName.includes('frambuaz') || productName.includes('frambuaz')) && 
          (productName.includes('cilek') || productName.includes('çilek')) && 
          productName.includes('klasik')) {
        return framwaffleJpg
      }
      // Bardak Waffle ürünleri - tüm bardak waffle'lar için
      if (productName.includes('bardak') && productName.includes('waffle')) {
        return bardakJpg
      }
      // Klasik Waffle ürünleri - tüm klasik waffle'lar için
      if (productName.includes('klasik') && productName.includes('waffle')) {
        return klasikJpg
      }
      // Kova Waffle ürünleri - tüm kova waffle'lar için
      if (productName.includes('kova') && productName.includes('waffle')) {
        return kovaJpg
      }
    }
    
    // EKSTRA ÇİKOLATA KATEGORİSİ
    if (categoryNameLower.includes('ekstra') && categoryNameLower.includes('cikolata')) {
      return ekstraJpeg
    }
    
    // FROZENLAR KATEGORİSİ
    if (categoryNameLower.includes('frozen')) {
      return frozenJpg
    }
    

    return null;
}
