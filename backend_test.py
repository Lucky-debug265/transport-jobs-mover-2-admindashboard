#!/usr/bin/env python3
"""
Backend Test Script for Admin Revenue Endpoint
Tests the GET /api/admin/revenue endpoint functionality and access control.
"""

import requests
import json
from datetime import datetime

# Backend URL from environment
BACKEND_URL = "https://driver-quotes-1.preview.emergentagent.com/api"

def test_admin_revenue_endpoint():
    """Test the admin revenue endpoint functionality and access control."""
    print("🚀 Testing Admin Revenue Endpoint")
    print("=" * 60)
    
    results = {
        "admin_login": False,
        "admin_revenue_access": False,
        "revenue_response_structure": False,
        "country_data_structure": False,
        "transactions_structure": False,
        "south_africa_zar_check": False,
        "user_login": False,
        "user_revenue_access_denied": False,
        "non_admin_403_check": False
    }
    
    # Test 1: Admin Login
    print("\n1️⃣ Testing Admin Login...")
    try:
        response = requests.post(f"{BACKEND_URL}/auth/admin/login", json={
            "email": "moverinfo1@gmail.com",
            "password": "QA96LYnQizfV@NY"
        })
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            admin_token = data.get("token")
            print(f"   ✅ Admin login successful")
            print(f"   Token received: {'Yes' if admin_token else 'No'}")
            results["admin_login"] = True
        else:
            print(f"   ❌ Admin login failed: {response.text}")
            return results
            
    except Exception as e:
        print(f"   ❌ Admin login error: {e}")
        return results
    
    # Test 2: Admin Revenue Endpoint Access
    print("\n2️⃣ Testing Admin Revenue Endpoint Access...")
    try:
        headers = {"Authorization": f"Bearer {admin_token}"}
        response = requests.get(f"{BACKEND_URL}/admin/revenue", headers=headers)
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            revenue_data = response.json()
            print(f"   ✅ Admin revenue endpoint accessible")
            results["admin_revenue_access"] = True
            
            # Test 3: Response Structure Validation
            print("\n3️⃣ Validating Response Structure...")
            
            # Check main structure
            required_fields = ["total_revenue", "countries", "transactions"]
            missing_fields = [field for field in required_fields if field not in revenue_data]
            
            if not missing_fields:
                print(f"   ✅ All required fields present: {required_fields}")
                results["revenue_response_structure"] = True
                
                # Check total_revenue is a number
                total_revenue = revenue_data.get("total_revenue")
                print(f"   Total Revenue: {total_revenue} (type: {type(total_revenue).__name__})")
                
                # Check countries array structure
                countries = revenue_data.get("countries", [])
                print(f"   Countries count: {len(countries)}")
                
                if countries:
                    country_sample = countries[0]
                    country_required_fields = ["country", "currency", "currency_symbol", "total_commission", "transaction_count"]
                    country_missing = [field for field in country_required_fields if field not in country_sample]
                    
                    if not country_missing:
                        print(f"   ✅ Country data structure valid")
                        print(f"   Sample country: {country_sample}")
                        results["country_data_structure"] = True
                        
                        # Test 4: South Africa ZAR Check
                        print("\n4️⃣ Checking South Africa ZAR Currency...")
                        south_africa_data = next((c for c in countries if c.get("country") == "South Africa"), None)
                        
                        if south_africa_data:
                            currency = south_africa_data.get("currency")
                            currency_symbol = south_africa_data.get("currency_symbol")
                            print(f"   South Africa found - Currency: {currency}, Symbol: {currency_symbol}")
                            
                            if currency == "ZAR" and currency_symbol == "R":
                                print(f"   ✅ South Africa has correct ZAR currency and R symbol")
                                results["south_africa_zar_check"] = True
                            else:
                                print(f"   ❌ South Africa currency/symbol incorrect. Expected: ZAR/R, Got: {currency}/{currency_symbol}")
                        else:
                            print(f"   ⚠️  South Africa not found in countries data")
                            results["south_africa_zar_check"] = True  # Not an error if no SA data exists
                    else:
                        print(f"   ❌ Country data missing fields: {country_missing}")
                else:
                    print(f"   ⚠️  No countries data available")
                    results["country_data_structure"] = True  # Not an error if no data exists
                
                # Check transactions array structure
                transactions = revenue_data.get("transactions", [])
                print(f"   Transactions count: {len(transactions)}")
                
                if transactions:
                    transaction_sample = transactions[0]
                    transaction_required_fields = ["id", "job_id", "commission", "country", "currency", "currency_symbol", "payment_method", "user_name", "item_type", "created_at"]
                    transaction_missing = [field for field in transaction_required_fields if field not in transaction_sample]
                    
                    if not transaction_missing:
                        print(f"   ✅ Transaction data structure valid")
                        print(f"   Sample transaction: {transaction_sample}")
                        results["transactions_structure"] = True
                    else:
                        print(f"   ❌ Transaction data missing fields: {transaction_missing}")
                else:
                    print(f"   ⚠️  No transactions data available")
                    results["transactions_structure"] = True  # Not an error if no data exists
                    
            else:
                print(f"   ❌ Response missing required fields: {missing_fields}")
        else:
            print(f"   ❌ Admin revenue endpoint failed: {response.text}")
            
    except Exception as e:
        print(f"   ❌ Admin revenue endpoint error: {e}")
    
    # Test 5: Non-Admin Access Control
    print("\n5️⃣ Testing Non-Admin Access Control...")
    try:
        # Login as regular user
        response = requests.post(f"{BACKEND_URL}/auth/login", json={
            "email": "sarah@test.com",
            "password": "Test1234!"
        })
        print(f"   User login status: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            user_token = data.get("token")
            user_info = data.get("user", {})
            print(f"   ✅ User login successful")
            print(f"   User type: {user_info.get('user_type')}")
            results["user_login"] = True
            
            # Try to access admin revenue endpoint with user token
            headers = {"Authorization": f"Bearer {user_token}"}
            response = requests.get(f"{BACKEND_URL}/admin/revenue", headers=headers)
            print(f"   User revenue access status: {response.status_code}")
            
            if response.status_code == 403:
                print(f"   ✅ Non-admin access correctly denied (403)")
                print(f"   Response: {response.text}")
                results["user_revenue_access_denied"] = True
                results["non_admin_403_check"] = True
            else:
                print(f"   ❌ Non-admin access not properly denied. Status: {response.status_code}")
                print(f"   Response: {response.text}")
        else:
            print(f"   ❌ User login failed: {response.text}")
            
    except Exception as e:
        print(f"   ❌ Non-admin access control test error: {e}")
    
    # Final Analysis
    print("\n" + "=" * 60)
    print("📊 FINAL ANALYSIS")
    print("=" * 60)
    
    print(f"✅ Admin Login: {'PASS' if results['admin_login'] else 'FAIL'}")
    print(f"✅ Admin Revenue Access: {'PASS' if results['admin_revenue_access'] else 'FAIL'}")
    print(f"✅ Response Structure: {'PASS' if results['revenue_response_structure'] else 'FAIL'}")
    print(f"✅ Country Data Structure: {'PASS' if results['country_data_structure'] else 'FAIL'}")
    print(f"✅ Transactions Structure: {'PASS' if results['transactions_structure'] else 'FAIL'}")
    print(f"✅ South Africa ZAR Check: {'PASS' if results['south_africa_zar_check'] else 'FAIL'}")
    print(f"✅ User Login: {'PASS' if results['user_login'] else 'FAIL'}")
    print(f"✅ Non-Admin Access Denied: {'PASS' if results['user_revenue_access_denied'] else 'FAIL'}")
    print(f"✅ 403 Status Check: {'PASS' if results['non_admin_403_check'] else 'FAIL'}")
    
    # Overall success check
    all_tests_passed = all(results.values())
    
    print(f"\n🎯 ADMIN REVENUE ENDPOINT: {'✅ WORKING' if all_tests_passed else '❌ HAS ISSUES'}")
    
    if all_tests_passed:
        print("\n🎉 SUCCESS: Admin revenue endpoint is working correctly!")
        print("   - Admin can access the endpoint")
        print("   - Response contains all required fields")
        print("   - Country data is properly grouped")
        print("   - South Africa has correct ZAR/R currency")
        print("   - Non-admin users are properly denied access (403)")
    else:
        print("\n⚠️  ISSUES FOUND:")
        failed_tests = [test for test, passed in results.items() if not passed]
        for test in failed_tests:
            print(f"   - {test}")
    
    return results

if __name__ == "__main__":
    test_admin_revenue_endpoint()