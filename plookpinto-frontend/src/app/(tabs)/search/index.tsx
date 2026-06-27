import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

export default function SearchScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');

  const mockDatabase = ['แอปเปิ้ลออร์แกนิค', 'แอปเปิ้ลฟูจิ', 'กล้วยหอม', 'กล้วยน้ำว้า', 'มะละกอฮอลแลนด์', 'ผักกาดขาว', 'ปุ๋ยคอก', 'ดินปลูก'];
  const popularSearches = ['ปุ๋ย', 'เมล็ดพันธุ์', 'แอปเปิ้ล', 'กล้วย', 'ผักออร์แกนิค', 'อุปกรณ์การเกษตร'];

  const suggestions = query.trim() === '' ? [] : mockDatabase.filter(item => item.includes(query));

  const handleSearch = (text: string) => {
    if (text.trim()) {
      router.push({ pathname: '/search/results', params: { q: text } });
    }
  };

  return (
    <View className="flex-1 bg-white">
      <View className="pt-14 pb-4 px-4 bg-white border-b border-slate-100 flex-row items-center">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <FontAwesome name="arrow-left" size={20} color="#5b8c4d" />
        </TouchableOpacity>
        <View className="flex-1 flex-row items-center bg-slate-100 rounded-xl px-4 py-2 border border-slate-200">
          <FontAwesome name="search" size={16} color="#94a3b8" />
          <TextInput
            autoFocus
            className="flex-1 ml-3 font-ibm-bold text-slate-800"
            placeholder="ค้นหาสินค้า..."
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => handleSearch(query)}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <FontAwesome name="times-circle" size={16} color="#cbd5e1" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView className="flex-1 bg-[#f8f9fa]" showsVerticalScrollIndicator={false}>
        {query.trim() === '' ? (
          <View className="p-4">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="text-sm font-ibm-bold text-slate-800">ยอดนิยม</Text>
            </View>
            <View className="flex-row flex-wrap">
              {popularSearches.map((item, index) => (
                <TouchableOpacity 
                  key={index} 
                  onPress={() => handleSearch(item)}
                  className="bg-white border border-slate-200 rounded-full px-4 py-2 mr-2 mb-2 shadow-sm"
                >
                  <Text className="text-xs font-ibm-bold text-slate-600">{item}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : (
          <View className="bg-white">
            {suggestions.length > 0 ? (
              suggestions.map((item, index) => (
                <TouchableOpacity 
                  key={index} 
                  onPress={() => handleSearch(item)}
                  className="flex-row items-center px-4 py-4 border-b border-slate-100"
                >
                  <FontAwesome name="search" size={14} color="#94a3b8" />
                  <Text className="ml-3 text-sm font-ibm-bold text-slate-700">{item}</Text>
                </TouchableOpacity>
              ))
            ) : (
              <View className="py-8 items-center">
                <Text className="text-slate-400 font-ibm-bold">ไม่พบคำค้นหาที่ใกล้เคียง</Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}